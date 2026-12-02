import crypto from 'node:crypto';
import request from 'supertest';
import { app } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { closePool } from '../../src/db/pool.js';
import { hashPassword } from '../../src/utils/password.js';
import { closeOwnerPool, ownerQuery } from '../helpers/db.js';

const ORIGIN = 'http://localhost:5173';
const PASS = 'FollowUpsTestPass!2026';
let passwordHash;

beforeAll(async () => {
  passwordHash = await hashPassword(PASS);
});

afterAll(async () => {
  await closePool();
  await closeOwnerPool();
});

function clinicDateOffset(days) {
  const target = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: env.CLINIC_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(target);
}

async function createClinicSetup() {
  const tag = crypto.randomUUID().slice(0, 8);
  const clinic = (
    await ownerQuery('INSERT INTO clinics (name) VALUES ($1) RETURNING id', [`FU Clinic ${tag}`])
  ).rows[0];
  const doctor = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, 'Dr. FU', 'DOCTOR', $3) RETURNING id, email`,
      [clinic.id, `doc-fu-${tag}@example.test`, passwordHash]
    )
  ).rows[0];
  const assistant = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, 'Asst FU', 'ASSISTANT', $3) RETURNING id, email`,
      [clinic.id, `asst-fu-${tag}@example.test`, passwordHash]
    )
  ).rows[0];
  const patient = (
    await ownerQuery(
      `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
       VALUES ($1, 'Alice FU', '+919844400077', $2) RETURNING id`,
      [clinic.id, doctor.id]
    )
  ).rows[0];
  const plan = (
    await ownerQuery(
      `INSERT INTO treatment_plans (clinic_id, patient_id, title, estimate_paise, created_by)
       VALUES ($1, $2, 'FU Plan', 100000, $3) RETURNING id`,
      [clinic.id, patient.id, doctor.id]
    )
  ).rows[0];
  return { clinic, doctor, assistant, patient, plan };
}

async function loginCookie(email) {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .set('Origin', ORIGIN)
    .send({ email, password: PASS });
  const setCookie = res.headers['set-cookie'] || [];
  return setCookie.find((c) => c.startsWith('access_token=')).split(';')[0];
}

describe('Follow-ups queue & visit nextSittingDate', () => {
  test('1. create validation: SITTING without planId 400; RECALL without plan OK; other-patient plan/visit 422; past/>5y 400; other clinic 404', async () => {
    const a = await createClinicSetup();
    const b = await createClinicSetup();
    const asstA = await loginCookie(a.assistant.email);
    const today = clinicDateOffset(0);
    const tomorrow = clinicDateOffset(1);
    const yesterday = clinicDateOffset(-1);
    const sixYears = clinicDateOffset(365 * 6);

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${a.patient.id}/follow-ups`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstA])
          .send({ kind: 'SITTING', dueDate: tomorrow })
      ).status
    ).toBe(400);

    const recall = await request(app)
      .post(`/api/v1/patients/${a.patient.id}/follow-ups`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstA])
      .send({ kind: 'RECALL', dueDate: today, note: '6-month scaling' });
    expect(recall.status).toBe(201);
    expect(recall.body.followUp.planId).toBeNull();

    const otherPatient = (
      await ownerQuery(
        `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
         VALUES ($1, 'Other FU', '+919844400088', $2) RETURNING id`,
        [a.clinic.id, a.doctor.id]
      )
    ).rows[0];
    const otherPlan = (
      await ownerQuery(
        `INSERT INTO treatment_plans (clinic_id, patient_id, title, estimate_paise, created_by)
         VALUES ($1, $2, 'Other Plan', 1000, $3) RETURNING id`,
        [a.clinic.id, otherPatient.id, a.doctor.id]
      )
    ).rows[0];

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${a.patient.id}/follow-ups`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstA])
          .send({ kind: 'SITTING', dueDate: tomorrow, planId: otherPlan.id })
      ).status
    ).toBe(422);

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${a.patient.id}/follow-ups`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstA])
          .send({ kind: 'CHECKUP', dueDate: yesterday })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${a.patient.id}/follow-ups`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstA])
          .send({ kind: 'CHECKUP', dueDate: sixYears })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${a.patient.id}/follow-ups`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstA])
          .send({ kind: 'CHECKUP', dueDate: tomorrow, clinicId: a.clinic.id })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${b.patient.id}/follow-ups`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstA])
          .send({ kind: 'CHECKUP', dueDate: tomorrow })
      ).status
    ).toBe(404);
  });

  test('2. buckets: overdue, today, upcoming (default 14 & days=60), DONE/CANCELLED excluded, daysOverdue', async () => {
    const { clinic, doctor, assistant, patient, plan } = await createClinicSetup();
    const asstCookie = await loginCookie(assistant.email);

    await ownerQuery(
      `INSERT INTO follow_ups (clinic_id, patient_id, plan_id, kind, due_date, status, created_by)
       VALUES
         ($1, $2, $3, 'SITTING', $4, 'PENDING', $8),
         ($1, $2, $3, 'CHECKUP', $5, 'PENDING', $8),
         ($1, $2, $3, 'RECALL', $6, 'PENDING', $8),
         ($1, $2, $3, 'RECALL', $7, 'PENDING', $8),
         ($1, $2, $3, 'CHECKUP', $4, 'DONE', $8),
         ($1, $2, $3, 'CHECKUP', $5, 'CANCELLED', $8)`,
      [
        clinic.id,
        patient.id,
        plan.id,
        clinicDateOffset(-3),
        clinicDateOffset(0),
        clinicDateOffset(5),
        clinicDateOffset(30),
        doctor.id,
      ]
    );

    const overdue = await request(app)
      .get('/api/v1/follow-ups')
      .query({ bucket: 'overdue' })
      .set('Cookie', [asstCookie]);
    expect(overdue.status).toBe(200);
    expect(overdue.body.items).toHaveLength(1);
    expect(overdue.body.items[0].daysOverdue).toBe(3);

    const today = await request(app)
      .get('/api/v1/follow-ups')
      .query({ bucket: 'today' })
      .set('Cookie', [asstCookie]);
    expect(today.status).toBe(200);
    expect(today.body.items).toHaveLength(1);
    expect(today.body.items[0].daysOverdue).toBe(0);

    const up14 = await request(app)
      .get('/api/v1/follow-ups')
      .query({ bucket: 'upcoming' })
      .set('Cookie', [asstCookie]);
    expect(up14.status).toBe(200);
    expect(up14.body.items).toHaveLength(1);
    expect(up14.body.items[0].dueDate).toBe(clinicDateOffset(5));

    const up60 = await request(app)
      .get('/api/v1/follow-ups')
      .query({ bucket: 'upcoming', days: 60 })
      .set('Cookie', [asstCookie]);
    expect(up60.status).toBe(200);
    expect(up60.body.items).toHaveLength(2);
    expect(up60.body.items.map((i) => i.dueDate)).toEqual([
      clinicDateOffset(5),
      clinicDateOffset(30),
    ]);
  });

  test('3. PATCH reschedules, marks DONE, rejects changing DONE (422), past date (400), cross-tenant (404)', async () => {
    const a = await createClinicSetup();
    const b = await createClinicSetup();
    const asstA = await loginCookie(a.assistant.email);
    const asstB = await loginCookie(b.assistant.email);

    const created = await request(app)
      .post(`/api/v1/patients/${a.patient.id}/follow-ups`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstA])
      .send({ kind: 'RECALL', dueDate: clinicDateOffset(3) });
    const fuId = created.body.followUp.id;

    expect(
      (
        await request(app)
          .patch(`/api/v1/follow-ups/${fuId}`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstA])
          .send({ dueDate: clinicDateOffset(-1) })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .patch(`/api/v1/follow-ups/${fuId}`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstB])
          .send({ status: 'DONE' })
      ).status
    ).toBe(404);

    const resched = await request(app)
      .patch(`/api/v1/follow-ups/${fuId}`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstA])
      .send({ dueDate: clinicDateOffset(7), note: 'Rescheduled' });
    expect(resched.status).toBe(200);
    expect(resched.body.followUp.dueDate).toBe(clinicDateOffset(7));

    const done = await request(app)
      .patch(`/api/v1/follow-ups/${fuId}`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstA])
      .send({ status: 'DONE' });
    expect(done.status).toBe(200);
    expect(done.body.followUp.status).toBe('DONE');

    expect(
      (
        await request(app)
          .patch(`/api/v1/follow-ups/${fuId}`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstA])
          .send({ status: 'CANCELLED' })
      ).status
    ).toBe(422);
  });

  test('4. tenant isolation on follow-ups list', async () => {
    const a = await createClinicSetup();
    const b = await createClinicSetup();
    const asstA = await loginCookie(a.assistant.email);
    const asstB = await loginCookie(b.assistant.email);

    await request(app)
      .post(`/api/v1/patients/${a.patient.id}/follow-ups`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstA])
      .send({ kind: 'CHECKUP', dueDate: clinicDateOffset(2) });

    const listB = await request(app)
      .get('/api/v1/follow-ups')
      .query({ bucket: 'upcoming' })
      .set('Cookie', [asstB]);
    expect(listB.status).toBe(200);
    expect(listB.body.items).toHaveLength(0);
  });

  test('5. visit with nextSittingDate creates SITTING follow-up; without planId -> 400 and no visit left; no createdAt', async () => {
    const { assistant, patient, plan } = await createClinicSetup();
    const asstCookie = await loginCookie(assistant.email);

    const bad = await request(app)
      .post(`/api/v1/patients/${patient.id}/visits`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({ nextSittingDate: clinicDateOffset(4) });
    expect(bad.status).toBe(400);

    const countBefore = (
      await ownerQuery('SELECT count(*)::int AS cnt FROM visits WHERE patient_id = $1', [patient.id])
    ).rows[0].cnt;
    expect(countBefore).toBe(0);

    const ok = await request(app)
      .post(`/api/v1/patients/${patient.id}/visits`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({
        planId: plan.id,
        teeth: [36],
        nextSittingDate: clinicDateOffset(4),
        nextSittingNote: 'Obturation sitting',
      });
    expect(ok.status).toBe(201);
    expect(ok.body.visit.createdAt).toBeUndefined();
    expect(ok.body.followUp).toMatchObject({
      patientId: patient.id,
      planId: plan.id,
      sourceVisitId: ok.body.visit.id,
      kind: 'SITTING',
      dueDate: clinicDateOffset(4),
      status: 'PENDING',
      note: 'Obturation sitting',
    });
  });

  test('6. audit rows FOLLOWUPS_VIEW, FOLLOWUP_CREATE, FOLLOWUP_UPDATE', async () => {
    const { clinic, assistant, patient } = await createClinicSetup();
    const asstCookie = await loginCookie(assistant.email);

    const created = await request(app)
      .post(`/api/v1/patients/${patient.id}/follow-ups`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({ kind: 'RECALL', dueDate: clinicDateOffset(1) });
    await request(app)
      .patch(`/api/v1/follow-ups/${created.body.followUp.id}`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({ status: 'DONE' });
    await request(app)
      .get('/api/v1/follow-ups')
      .query({ bucket: 'upcoming' })
      .set('Cookie', [asstCookie]);

    const audits = (
      await ownerQuery(
        'SELECT action, patient_id, metadata FROM audit_logs WHERE clinic_id = $1 ORDER BY id ASC',
        [clinic.id]
      )
    ).rows;
    expect(audits.some((a) => a.action === 'FOLLOWUP_CREATE')).toBe(true);
    expect(audits.some((a) => a.action === 'FOLLOWUP_UPDATE')).toBe(true);
    const view = audits.find((a) => a.action === 'FOLLOWUPS_VIEW');
    expect(view).toBeDefined();
    expect(view.patient_id).toBeNull();
    expect(view.metadata).toEqual({ bucket: 'upcoming', resultCount: 0 });
  });

  test('7. timezone: response today matches clinic-local date in CLINIC_TIMEZONE', async () => {
    const { assistant } = await createClinicSetup();
    const asstCookie = await loginCookie(assistant.email);

    const res = await request(app)
      .get('/api/v1/follow-ups')
      .query({ bucket: 'today' })
      .set('Cookie', [asstCookie]);
    expect(res.status).toBe(200);
    expect(res.body.today).toBe(clinicDateOffset(0));
  });
});
