import crypto from 'node:crypto';
import request from 'supertest';
import { app } from '../../src/app.js';
import { closePool } from '../../src/db/pool.js';
import { hashPassword } from '../../src/utils/password.js';
import { closeOwnerPool, ownerQuery } from '../helpers/db.js';

const ORIGIN = 'http://localhost:5173';
const PASS = 'VisitsTestPass!2026';
let passwordHash;

beforeAll(async () => {
  passwordHash = await hashPassword(PASS);
});

afterAll(async () => {
  await closePool();
  await closeOwnerPool();
});

async function createClinicSetup() {
  const tag = crypto.randomUUID().slice(0, 8);
  const clinic = (
    await ownerQuery('INSERT INTO clinics (name) VALUES ($1) RETURNING id', [`Visits Clinic ${tag}`])
  ).rows[0];
  const doctor = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, 'Dr. Visits', 'DOCTOR', $3) RETURNING id, email`,
      [clinic.id, `doc-vs-${tag}@example.test`, passwordHash]
    )
  ).rows[0];
  const assistant = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, 'Asst Visits', 'ASSISTANT', $3) RETURNING id, email`,
      [clinic.id, `asst-vs-${tag}@example.test`, passwordHash]
    )
  ).rows[0];
  const patient = (
    await ownerQuery(
      `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
       VALUES ($1, 'Visit Patient', '+919822200033', $2) RETURNING id`,
      [clinic.id, doctor.id]
    )
  ).rows[0];
  return { clinic, doctor, assistant, patient };
}

async function loginCookie(email) {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .set('Origin', ORIGIN)
    .send({ email, password: PASS });
  const setCookie = res.headers['set-cookie'] || [];
  return setCookie.find((c) => c.startsWith('access_token=')).split(';')[0];
}

describe('Visits & Versioned Notes API', () => {
  test('1. ASSISTANT and DOCTOR create visits 201; invalid/duplicate teeth -> 400', async () => {
    const { doctor, assistant, patient } = await createClinicSetup();
    const docCookie = await loginCookie(doctor.email);
    const asstCookie = await loginCookie(assistant.email);

    const r1 = await request(app)
      .post(`/api/v1/patients/${patient.id}/visits`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({ teeth: [36, 11] });
    expect(r1.status).toBe(201);
    expect(r1.body.visit.teeth).toEqual([11, 36]);

    const r2 = await request(app)
      .post(`/api/v1/patients/${patient.id}/visits`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ teeth: [48] });
    expect(r2.status).toBe(201);

    for (const badTeeth of [[19], [49], [0], [5], [11, 11], ['11']]) {
      const bad = await request(app)
        .post(`/api/v1/patients/${patient.id}/visits`)
        .set('Origin', ORIGIN)
        .set('Cookie', [asstCookie])
        .send({ teeth: badTeeth });
      expect(bad.status).toBe(400);
    }
  });

  test('2. cross-patient planId -> 422; wrong-plan stepId -> 422; stepId without planId -> 400; other clinic -> 404; future >24h -> 400', async () => {
    const a = await createClinicSetup();
    const b = await createClinicSetup();
    const docA = await loginCookie(a.doctor.email);

    const otherPatient = (
      await ownerQuery(
        `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
         VALUES ($1, 'Other Patient', '+919822200044', $2) RETURNING id`,
        [a.clinic.id, a.doctor.id]
      )
    ).rows[0];

    const planOther = await request(app)
      .post(`/api/v1/patients/${otherPatient.id}/plans`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docA])
      .send({ title: 'Other Plan', estimatePaise: 1000, steps: [{ title: 'S1' }] });

    const planOwn = await request(app)
      .post(`/api/v1/patients/${a.patient.id}/plans`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docA])
      .send({ title: 'Own Plan', estimatePaise: 1000, steps: [{ title: 'S1' }] });

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${a.patient.id}/visits`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docA])
          .send({ planId: planOther.body.plan.id })
      ).status
    ).toBe(422);

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${a.patient.id}/visits`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docA])
          .send({
            planId: planOwn.body.plan.id,
            stepId: planOther.body.plan.steps[0].id,
          })
      ).status
    ).toBe(422);

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${a.patient.id}/visits`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docA])
          .send({ stepId: planOwn.body.plan.steps[0].id })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${b.patient.id}/visits`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docA])
          .send({})
      ).status
    ).toBe(404);

    const tooFuture = new Date(Date.now() + 25 * 60 * 60 * 1000).toISOString();
    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${a.patient.id}/visits`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docA])
          .send({ visitedAt: tooFuture })
      ).status
    ).toBe(400);
  });

  test('3. list ordering, limit, before cursor, nextBefore, tooth filter, and plan/step info', async () => {
    const { doctor, patient } = await createClinicSetup();
    const docCookie = await loginCookie(doctor.email);

    const pRes = await request(app)
      .post(`/api/v1/patients/${patient.id}/plans`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ title: 'RCT Plan', estimatePaise: 500000, steps: [{ title: 'Sitting 1' }] });
    const planId = pRes.body.plan.id;
    const stepId = pRes.body.plan.steps[0].id;

    await request(app)
      .post(`/api/v1/patients/${patient.id}/visits`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ visitedAt: '2026-01-01T10:00:00Z', teeth: [11] });

    await request(app)
      .post(`/api/v1/patients/${patient.id}/visits`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ visitedAt: '2026-01-02T10:00:00Z', teeth: [36], planId, stepId });

    await request(app)
      .post(`/api/v1/patients/${patient.id}/visits`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ visitedAt: '2026-01-03T10:00:00Z', teeth: [11, 36] });

    const page1 = await request(app)
      .get(`/api/v1/patients/${patient.id}/visits`)
      .query({ limit: 2 })
      .set('Cookie', [docCookie]);
    expect(page1.status).toBe(200);
    expect(page1.body.visits).toHaveLength(2);
    expect(page1.body.nextBefore).toBeTruthy();
    expect(page1.body.visits[1].plan).toEqual({ id: planId, title: 'RCT Plan' });
    expect(page1.body.visits[1].step).toEqual({ id: stepId, seq: 1, title: 'Sitting 1' });

    const page2 = await request(app)
      .get(`/api/v1/patients/${patient.id}/visits`)
      .query({ limit: 2, before: page1.body.nextBefore })
      .set('Cookie', [docCookie]);
    expect(page2.status).toBe(200);
    expect(page2.body.visits).toHaveLength(1);
    expect(page2.body.nextBefore).toBeNull();

    const filtered = await request(app)
      .get(`/api/v1/patients/${patient.id}/visits`)
      .query({ tooth: 36 })
      .set('Cookie', [docCookie]);
    expect(filtered.status).toBe(200);
    expect(filtered.body.visits).toHaveLength(2);
  });

  test('4. notes: DOCTOR creates v1 then v2; list shows v2; ASSISTANT 403; validation; cross-tenant 404', async () => {
    const a = await createClinicSetup();
    const b = await createClinicSetup();
    const docA = await loginCookie(a.doctor.email);
    const asstA = await loginCookie(a.assistant.email);
    const docB = await loginCookie(b.doctor.email);

    const vRes = await request(app)
      .post(`/api/v1/patients/${a.patient.id}/visits`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstA])
      .send({ teeth: [36] });
    const visitId = vRes.body.visit.id;

    const n1 = await request(app)
      .post(`/api/v1/visits/${visitId}/notes`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docA])
      .send({ clinicalNotes: 'Initial note v1', prescription: 'Amoxicillin' });
    expect(n1.status).toBe(201);
    expect(n1.body.note.version).toBe(1);

    const n2 = await request(app)
      .post(`/api/v1/visits/${visitId}/notes`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docA])
      .send({ clinicalNotes: 'Updated note v2', postOp: 'Warm saline rinse' });
    expect(n2.status).toBe(201);
    expect(n2.body.note.version).toBe(2);

    // ASSISTANT can read the list including note text
    const listAsst = await request(app)
      .get(`/api/v1/patients/${a.patient.id}/visits`)
      .set('Cookie', [asstA]);
    expect(listAsst.status).toBe(200);
    expect(listAsst.body.visits[0].note.version).toBe(2);
    expect(listAsst.body.visits[0].note.clinicalNotes).toBe('Updated note v2');

    // ASSISTANT cannot post note
    expect(
      (
        await request(app)
          .post(`/api/v1/visits/${visitId}/notes`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstA])
          .send({ clinicalNotes: 'Blocked' })
      ).status
    ).toBe(403);

    // Empty body & >10000 chars -> 400
    expect(
      (
        await request(app)
          .post(`/api/v1/visits/${visitId}/notes`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docA])
          .send({})
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post(`/api/v1/visits/${visitId}/notes`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docA])
          .send({ clinicalNotes: 'x'.repeat(10001) })
      ).status
    ).toBe(400);

    // Cross-tenant -> 404
    expect(
      (
        await request(app)
          .post(`/api/v1/visits/${visitId}/notes`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docB])
          .send({ clinicalNotes: 'Cross tenant' })
      ).status
    ).toBe(404);
  });

  test('5. concurrency: 5 parallel POST notes on same visit all succeed with versions {1,2,3,4,5}', async () => {
    const { doctor, patient } = await createClinicSetup();
    const docCookie = await loginCookie(doctor.email);

    const vRes = await request(app)
      .post(`/api/v1/patients/${patient.id}/visits`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({});
    const visitId = vRes.body.visit.id;

    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        request(app)
          .post(`/api/v1/visits/${visitId}/notes`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docCookie])
          .send({ clinicalNotes: `Parallel note ${i}` })
      )
    );

    expect(results.every((r) => r.status === 201)).toBe(true);
    const versions = new Set(results.map((r) => r.body.note.version));
    expect(versions).toEqual(new Set([1, 2, 3, 4, 5]));
  });

  test('6. audit rows VISIT_CREATE, VISITS_VIEW, NOTE_CREATE exist without note text in metadata', async () => {
    const { clinic, doctor, patient } = await createClinicSetup();
    const docCookie = await loginCookie(doctor.email);

    const vRes = await request(app)
      .post(`/api/v1/patients/${patient.id}/visits`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({});
    const visitId = vRes.body.visit.id;

    await request(app)
      .post(`/api/v1/visits/${visitId}/notes`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ clinicalNotes: 'ConfidentialNoteTextXYZ' });

    await request(app)
      .get(`/api/v1/patients/${patient.id}/visits`)
      .set('Cookie', [docCookie]);

    const audits = (
      await ownerQuery(
        'SELECT action, metadata FROM audit_logs WHERE clinic_id = $1 AND patient_id = $2',
        [clinic.id, patient.id]
      )
    ).rows;

    const actions = audits.map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['VISIT_CREATE', 'NOTE_CREATE', 'VISITS_VIEW']));

    const noteAudit = audits.find((a) => a.action === 'NOTE_CREATE');
    expect(JSON.stringify(noteAudit.metadata)).not.toContain('ConfidentialNoteTextXYZ');
  });
});
