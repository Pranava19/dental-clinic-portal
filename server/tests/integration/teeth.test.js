import crypto from 'node:crypto';
import request from 'supertest';
import { app } from '../../src/app.js';
import { closePool } from '../../src/db/pool.js';
import { hashPassword } from '../../src/utils/password.js';
import { closeOwnerPool, ownerQuery } from '../helpers/db.js';

const ORIGIN = 'http://localhost:5173';
const PASS = 'TeethTestPass!2026';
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
    await ownerQuery('INSERT INTO clinics (name) VALUES ($1) RETURNING id', [`Teeth Clinic ${tag}`])
  ).rows[0];
  const doctor = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, 'Dr. Teeth', 'DOCTOR', $3) RETURNING id, email`,
      [clinic.id, `doc-th-${tag}@example.test`, passwordHash]
    )
  ).rows[0];
  const assistant = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, 'Asst Teeth', 'ASSISTANT', $3) RETURNING id, email`,
      [clinic.id, `asst-th-${tag}@example.test`, passwordHash]
    )
  ).rows[0];
  const patient = (
    await ownerQuery(
      `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
       VALUES ($1, 'Teeth Patient', '+919855500011', $2) RETURNING id`,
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
  return res.headers['set-cookie'].find((c) => c.startsWith('access_token=')).split(';')[0];
}

describe('Odontogram /teeth API', () => {
  test('1. GET /teeth returns all 32 FDI teeth defaulting to HEALTHY', async () => {
    const { assistant, patient } = await createClinicSetup();
    const asstCookie = await loginCookie(assistant.email);

    const res = await request(app)
      .get(`/api/v1/patients/${patient.id}/teeth`)
      .set('Cookie', [asstCookie]);
    expect(res.status).toBe(200);
    expect(res.body.teeth).toHaveLength(32);
    expect(res.body.teeth.every((t) => t.status === 'HEALTHY')).toBe(true);
  });

  test('2. DOCTOR records CARIES -> RCT_ONGOING -> CROWN_BRIDGE on 36; GET /teeth and GET /teeth/36 reflect history, visits, and active media', async () => {
    const { clinic, doctor, assistant, patient } = await createClinicSetup();
    const docCookie = await loginCookie(doctor.email);
    const asstCookie = await loginCookie(assistant.email);

    const visitRes = await request(app)
      .post(`/api/v1/patients/${patient.id}/visits`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({ teeth: [36] });
    const visitId = visitRes.body.visit.id;

    // Seed an active media item linked to tooth 36
    const mediaId = crypto.randomUUID();
    await ownerQuery(
      `INSERT INTO media (id, clinic_id, patient_id, kind, phase, object_key, mime_type, size_bytes, status, uploaded_by, activated_at)
       VALUES ($1, $2, $3, 'XRAY', 'PRE_OP', $4, 'image/png', 1024, 'ACTIVE', $5, now())`,
      [mediaId, clinic.id, patient.id, `media/${clinic.id}/${mediaId}`, doctor.id]
    );
    await ownerQuery(
      'INSERT INTO media_teeth (clinic_id, patient_id, media_id, tooth) VALUES ($1, $2, $3, 36)',
      [clinic.id, patient.id, mediaId]
    );

    for (const status of ['CARIES', 'RCT_ONGOING', 'CROWN_BRIDGE']) {
      const ev = await request(app)
        .post(`/api/v1/patients/${patient.id}/teeth/36/events`)
        .set('Origin', ORIGIN)
        .set('Cookie', [docCookie])
        .send({ status, visitId, note: `Stage ${status}` });
      expect(ev.status).toBe(201);
    }

    const teethRes = await request(app)
      .get(`/api/v1/patients/${patient.id}/teeth`)
      .set('Cookie', [asstCookie]);
    expect(teethRes.status).toBe(200);
    const t36 = teethRes.body.teeth.find((t) => t.tooth === 36);
    expect(t36.status).toBe('CROWN_BRIDGE');

    const histRes = await request(app)
      .get(`/api/v1/patients/${patient.id}/teeth/36`)
      .set('Cookie', [asstCookie]);
    expect(histRes.status).toBe(200);
    expect(histRes.body.currentStatus).toBe('CROWN_BRIDGE');
    expect(histRes.body.events.map((e) => e.status)).toEqual([
      'CROWN_BRIDGE',
      'RCT_ONGOING',
      'CARIES',
    ]);
    expect(histRes.body.visits).toHaveLength(1);
    expect(histRes.body.media).toHaveLength(1);
    expect(histRes.body.media[0].id).toBe(mediaId);
  });

  test('3. RBAC, validation, cross-patient visit, cross-tenant 404, and audit rows', async () => {
    const a = await createClinicSetup();
    const b = await createClinicSetup();
    const docA = await loginCookie(a.doctor.email);
    const asstA = await loginCookie(a.assistant.email);
    const docB = await loginCookie(b.doctor.email);

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${a.patient.id}/teeth/36/events`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstA])
          .send({ status: 'CARIES' })
      ).status
    ).toBe(403);

    for (const badFdi of [19, 51, 0]) {
      expect(
        (
          await request(app)
            .post(`/api/v1/patients/${a.patient.id}/teeth/${badFdi}/events`)
            .set('Origin', ORIGIN)
            .set('Cookie', [docA])
            .send({ status: 'CARIES' })
        ).status
      ).toBe(400);
    }

    const otherPatient = (
      await ownerQuery(
        `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
         VALUES ($1, 'Other', '+919855500022', $2) RETURNING id`,
        [a.clinic.id, a.doctor.id]
      )
    ).rows[0];
    const otherVisit = (
      await ownerQuery(
        'INSERT INTO visits (clinic_id, patient_id, created_by) VALUES ($1, $2, $3) RETURNING id',
        [a.clinic.id, otherPatient.id, a.doctor.id]
      )
    ).rows[0];

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${a.patient.id}/teeth/36/events`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docA])
          .send({ status: 'CARIES', visitId: otherVisit.id })
      ).status
    ).toBe(422);

    expect(
      (
        await request(app)
          .get(`/api/v1/patients/${a.patient.id}/teeth`)
          .set('Cookie', [docB])
      ).status
    ).toBe(404);

    await request(app)
      .post(`/api/v1/patients/${a.patient.id}/teeth/36/events`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docA])
      .send({ status: 'FILLED' });
    await request(app).get(`/api/v1/patients/${a.patient.id}/teeth`).set('Cookie', [docA]);
    await request(app).get(`/api/v1/patients/${a.patient.id}/teeth/36`).set('Cookie', [docA]);

    const audits = (
      await ownerQuery(
        'SELECT action FROM audit_logs WHERE clinic_id = $1 AND patient_id = $2',
        [a.clinic.id, a.patient.id]
      )
    ).rows.map((r) => r.action);
    expect(audits).toEqual(
      expect.arrayContaining(['TEETH_VIEW', 'TOOTH_HISTORY_VIEW', 'TOOTH_EVENT_CREATE'])
    );
  });
});
