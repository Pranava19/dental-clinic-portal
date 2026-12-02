import crypto from 'node:crypto';
import request from 'supertest';
import { app } from '../../src/app.js';
import { closePool } from '../../src/db/pool.js';
import { withTenant } from '../../src/db/withTenant.js';
import { ALERT_TYPES } from '../../src/modules/alerts/schema.js';
import { hashPassword } from '../../src/utils/password.js';
import { closeOwnerPool, ownerQuery } from '../helpers/db.js';

const ORIGIN = 'http://localhost:5173';
const PASS = 'AlertsTestPass!2026';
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
    await ownerQuery('INSERT INTO clinics (name) VALUES ($1) RETURNING id', [`Alerts Clinic ${tag}`])
  ).rows[0];
  const doctor = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, 'Dr. Alert', 'DOCTOR', $3) RETURNING id, email`,
      [clinic.id, `doc-al-${tag}@example.test`, passwordHash]
    )
  ).rows[0];
  const assistant = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, 'Asst Alert', 'ASSISTANT', $3) RETURNING id, email`,
      [clinic.id, `asst-al-${tag}@example.test`, passwordHash]
    )
  ).rows[0];
  const patient = (
    await ownerQuery(
      `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
       VALUES ($1, 'Alert Patient', '+919899900011', $2) RETURNING id`,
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

describe('Medical Alerts API', () => {
  test('1. DOCTOR creates alerts of every type; ASSISTANT gets 403 on POST and PATCH', async () => {
    const { doctor, assistant, patient } = await createClinicSetup();
    const docCookie = await loginCookie(doctor.email);
    const asstCookie = await loginCookie(assistant.email);

    let lastAlertId;
    for (const type of ALERT_TYPES) {
      const payload =
        type === 'DRUG_ALLERGY' || type === 'CUSTOM'
          ? { type, detail: `${type} detail`, severity: 'HIGH' }
          : { type };
      const res = await request(app)
        .post(`/api/v1/patients/${patient.id}/alerts`)
        .set('Origin', ORIGIN)
        .set('Cookie', [docCookie])
        .send(payload);
      expect(res.status).toBe(201);
      expect(res.body.alert.type).toBe(type);
      lastAlertId = res.body.alert.id;
    }

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${patient.id}/alerts`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstCookie])
          .send({ type: 'DIABETES' })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .patch(`/api/v1/alerts/${lastAlertId}`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstCookie])
          .send({ isActive: false })
      ).status
    ).toBe(403);
  });

  test('2. validation & tenant 404: DRUG_ALLERGY/CUSTOM without detail -> 400; bad type -> 400; other clinic -> 404', async () => {
    const a = await createClinicSetup();
    const b = await createClinicSetup();
    const docCookieA = await loginCookie(a.doctor.email);

    for (const type of ['DRUG_ALLERGY', 'CUSTOM']) {
      expect(
        (
          await request(app)
            .post(`/api/v1/patients/${a.patient.id}/alerts`)
            .set('Origin', ORIGIN)
            .set('Cookie', [docCookieA])
            .send({ type })
        ).status
      ).toBe(400);
    }

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${a.patient.id}/alerts`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docCookieA])
          .send({ type: 'UNKNOWN_TYPE' })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${b.patient.id}/alerts`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docCookieA])
          .send({ type: 'DIABETES' })
      ).status
    ).toBe(404);
  });

  test('3. PATCH isActive=false hides from profile; unknown key type -> 400; clearing CUSTOM detail -> 400', async () => {
    const { doctor, patient } = await createClinicSetup();
    const docCookie = await loginCookie(doctor.email);

    const created = await request(app)
      .post(`/api/v1/patients/${patient.id}/alerts`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ type: 'CUSTOM', detail: 'Pacemaker', severity: 'HIGH' });
    const alertId = created.body.alert.id;

    expect(
      (
        await request(app)
          .patch(`/api/v1/alerts/${alertId}`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docCookie])
          .send({ type: 'ASTHMA' })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .patch(`/api/v1/alerts/${alertId}`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docCookie])
          .send({ detail: null })
      ).status
    ).toBe(400);

    const deactivated = await request(app)
      .patch(`/api/v1/alerts/${alertId}`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ isActive: false });
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.alert.isActive).toBe(false);

    const profile = await request(app)
      .get(`/api/v1/patients/${patient.id}`)
      .set('Cookie', [docCookie]);
    expect(profile.status).toBe(200);
    expect(profile.body.alerts).toHaveLength(0);
  });

  test('4. defense in depth: direct withTenant INSERT into medical_alerts fails for ASSISTANT (42501) and succeeds for DOCTOR', async () => {
    const { clinic, doctor, assistant, patient } = await createClinicSetup();

    await expect(
      withTenant({ clinicId: clinic.id, role: 'ASSISTANT' }, (client) =>
        client.query(
          `INSERT INTO medical_alerts (patient_id, type, created_by)
           VALUES ($1, 'DIABETES', $2)`,
          [patient.id, assistant.id]
        )
      )
    ).rejects.toMatchObject({ code: '42501' });

    const ok = await withTenant({ clinicId: clinic.id, role: 'DOCTOR' }, (client) =>
      client.query(
        `INSERT INTO medical_alerts (patient_id, type, created_by)
         VALUES ($1, 'DIABETES', $2) RETURNING id`,
        [patient.id, doctor.id]
      )
    );
    expect(ok.rows).toHaveLength(1);
  });

  test('5. audit rows ALERT_CREATE and ALERT_UPDATE exist with patient_id', async () => {
    const { clinic, doctor, patient } = await createClinicSetup();
    const docCookie = await loginCookie(doctor.email);

    const created = await request(app)
      .post(`/api/v1/patients/${patient.id}/alerts`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ type: 'ASTHMA', severity: 'MEDIUM' });
    const alertId = created.body.alert.id;

    await request(app)
      .patch(`/api/v1/alerts/${alertId}`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ severity: 'HIGH' });

    const audits = (
      await ownerQuery(
        `SELECT action, patient_id, metadata FROM audit_logs
         WHERE clinic_id = $1 AND patient_id = $2 ORDER BY id ASC`,
        [clinic.id, patient.id]
      )
    ).rows;

    expect(audits.some((a) => a.action === 'ALERT_CREATE' && a.patient_id === patient.id)).toBe(true);
    expect(audits.some((a) => a.action === 'ALERT_UPDATE' && a.patient_id === patient.id)).toBe(true);
  });
});
