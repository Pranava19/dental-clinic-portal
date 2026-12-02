import crypto from 'node:crypto';
import { jest } from '@jest/globals';
import request from 'supertest';
import { hashPassword } from '../../src/utils/password.js';
import { closeOwnerPool, ownerQuery } from '../helpers/db.js';

let failNextAudit = false;
const actualAudit = await import('../../src/modules/audit/queries.js');

await jest.unstable_mockModule('../../src/modules/audit/queries.js', () => ({
  writeAudit: async (client, payload) => {
    if (failNextAudit) {
      throw new Error('Simulated audit write failure');
    }
    return actualAudit.writeAudit(client, payload);
  },
}));

const { app } = await import('../../src/app.js');
const { closePool } = await import('../../src/db/pool.js');

const ORIGIN = 'http://localhost:5173';
const PASS = 'PatientTestPass!2026';
let passwordHash;

beforeAll(async () => {
  passwordHash = await hashPassword(PASS);
});

afterAll(async () => {
  await closePool();
  await closeOwnerPool();
});

async function createClinicWithUsers() {
  const tag = crypto.randomUUID().slice(0, 8);
  const clinic = (
    await ownerQuery('INSERT INTO clinics (name) VALUES ($1) RETURNING id, name', [
      `Patients Clinic ${tag}`,
    ])
  ).rows[0];

  const doctor = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, $3, 'DOCTOR', $4) RETURNING id, email, role`,
      [clinic.id, `doc-${tag}@example.test`, `Dr. ${tag}`, passwordHash]
    )
  ).rows[0];

  const assistant = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, $3, 'ASSISTANT', $4) RETURNING id, email, role`,
      [clinic.id, `asst-${tag}@example.test`, `Asst ${tag}`, passwordHash]
    )
  ).rows[0];

  return { clinic, doctor, assistant, tag };
}

async function loginCookie(email) {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .set('Origin', ORIGIN)
    .send({ email, password: PASS });
  expect(res.status).toBe(200);
  const setCookie = res.headers['set-cookie'] || [];
  const accessHeader = setCookie.find((c) => c.startsWith('access_token='));
  return accessHeader.split(';')[0];
}

describe('Patients API', () => {
  test('1. create as ASSISTANT and DOCTOR both 201, regNo valid, phone normalized, name collapsed', async () => {
    const { doctor, assistant } = await createClinicWithUsers();
    const docCookie = await loginCookie(doctor.email);
    const asstCookie = await loginCookie(assistant.email);

    const r1 = await request(app)
      .post('/api/v1/patients')
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({
        fullName: '  Rohan   Kumar   Sharma  ',
        dob: '1992-05-14',
        sex: 'M',
        phone: '98765 43210',
        address: '12 MG Road',
      });

    expect(r1.status).toBe(201);
    expect(r1.body.patient.regNo).toMatch(/^DN-\d{4}-\d{4,}$/);
    expect(r1.body.patient.fullName).toBe('Rohan Kumar Sharma');
    expect(r1.body.patient.phone).toBe('+919876543210');

    const dbRow = (
      await ownerQuery('SELECT phone_e164, full_name FROM patients WHERE id = $1', [
        r1.body.patient.id,
      ])
    ).rows[0];
    expect(dbRow.phone_e164).toBe('+919876543210');
    expect(dbRow.full_name).toBe('Rohan Kumar Sharma');

    const r2 = await request(app)
      .post('/api/v1/patients')
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({
        fullName: 'Meera Iyer',
        phone: '+91 98765-43211',
      });
    expect(r2.status).toBe(201);
    expect(r2.body.patient.regNo).not.toBe(r1.body.patient.regNo);
  });

  test('2. create rejects invalid fields, unknown keys, missing auth, missing Origin', async () => {
    const { assistant } = await createClinicWithUsers();
    const asstCookie = await loginCookie(assistant.email);

    expect((await request(app).post('/api/v1/patients').set('Origin', ORIGIN).send({})).status).toBe(
      401
    );
    expect((await request(app).post('/api/v1/patients').set('Cookie', [asstCookie]).send({})).status).toBe(
      403
    );

    const badPayloads = [
      { fullName: 'Valid Name', phone: '12345' },
      { fullName: 'Valid Name', phone: '9876543210', dob: '2099-01-01' },
      { fullName: 'Valid Name', phone: '9876543210', sex: 'UNKNOWN' },
      { fullName: 'A', phone: '9876543210' },
      { fullName: 'Valid Name', phone: '9876543210', regNo: 'DN-2026-9999' },
      { fullName: 'Valid Name', phone: '9876543210', clinicId: crypto.randomUUID() },
      { fullName: 'Valid Name', phone: '9876543210', createdBy: crypto.randomUUID() },
    ];

    for (const payload of badPayloads) {
      const res = await request(app)
        .post('/api/v1/patients')
        .set('Origin', ORIGIN)
        .set('Cookie', [asstCookie])
        .send(payload);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  test('3. search by regNo (including lowercase) works; malformed regNo -> 400', async () => {
    const { assistant } = await createClinicWithUsers();
    const asstCookie = await loginCookie(assistant.email);

    const created = await request(app)
      .post('/api/v1/patients')
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({ fullName: 'Kavita Desai', phone: '9811122233' });
    const regNo = created.body.patient.regNo;

    const exact = await request(app)
      .get('/api/v1/patients')
      .query({ regNo })
      .set('Cookie', [asstCookie]);
    expect(exact.status).toBe(200);
    expect(exact.body.results).toHaveLength(1);
    expect(exact.body.results[0].id).toBe(created.body.patient.id);

    const lower = await request(app)
      .get('/api/v1/patients')
      .query({ regNo: regNo.toLowerCase() })
      .set('Cookie', [asstCookie]);
    expect(lower.status).toBe(200);
    expect(lower.body.results).toHaveLength(1);

    const bad = await request(app)
      .get('/api/v1/patients')
      .query({ regNo: 'BAD-123' })
      .set('Cookie', [asstCookie]);
    expect(bad.status).toBe(400);
  });

  test('4. search by phone returns multiple patients sharing a number in any format', async () => {
    const { assistant } = await createClinicWithUsers();
    const asstCookie = await loginCookie(assistant.email);
    const sharedTail = String(Math.floor(10000000 + Math.random() * 89999999));
    const sharedPhone = `98${sharedTail}`;

    await request(app)
      .post('/api/v1/patients')
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({ fullName: 'Parent One', phone: sharedPhone });
    await request(app)
      .post('/api/v1/patients')
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({ fullName: 'Child Two', phone: `+91 ${sharedPhone.slice(0, 5)} ${sharedPhone.slice(5)}` });

    const res = await request(app)
      .get('/api/v1/patients')
      .query({ phone: `0${sharedPhone}` })
      .set('Cookie', [asstCookie]);
    expect(res.status).toBe(200);
    expect(res.body.results).toHaveLength(2);
  });

  test('5. search by name with typo finds patient; short name or 0/2 keys -> 400', async () => {
    const { assistant } = await createClinicWithUsers();
    const asstCookie = await loginCookie(assistant.email);

    const created = await request(app)
      .post('/api/v1/patients')
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({ fullName: 'Siddharth Kulkarni', phone: '9822233344' });

    const typo = await request(app)
      .get('/api/v1/patients')
      .query({ name: 'Sidharth Kulkarn' })
      .set('Cookie', [asstCookie]);
    expect(typo.status).toBe(200);
    expect(typo.body.results.some((r) => r.id === created.body.patient.id)).toBe(true);

    expect(
      (
        await request(app)
          .get('/api/v1/patients')
          .query({ name: 'ab' })
          .set('Cookie', [asstCookie])
      ).status
    ).toBe(400);

    expect(
      (await request(app).get('/api/v1/patients').set('Cookie', [asstCookie])).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .get('/api/v1/patients')
          .query({ name: 'Siddharth', phone: '9822233344' })
          .set('Cookie', [asstCookie])
      ).status
    ).toBe(400);
  });

  test('6. tenant isolation: clinic B cannot find, view, or patch clinic A patient', async () => {
    const a = await createClinicWithUsers();
    const b = await createClinicWithUsers();
    const cookieA = await loginCookie(a.doctor.email);
    const cookieB = await loginCookie(b.doctor.email);

    const created = await request(app)
      .post('/api/v1/patients')
      .set('Origin', ORIGIN)
      .set('Cookie', [cookieA])
      .send({ fullName: 'Unique Isolation Name', phone: '9833344455' });
    const pA = created.body.patient;

    const sReg = await request(app)
      .get('/api/v1/patients')
      .query({ regNo: pA.regNo })
      .set('Cookie', [cookieB]);
    expect(sReg.status).toBe(200);
    expect(sReg.body.results).toHaveLength(0);

    const sPhone = await request(app)
      .get('/api/v1/patients')
      .query({ phone: '9833344455' })
      .set('Cookie', [cookieB]);
    expect(sPhone.status).toBe(200);
    expect(sPhone.body.results).toHaveLength(0);

    const sName = await request(app)
      .get('/api/v1/patients')
      .query({ name: 'Unique Isolation' })
      .set('Cookie', [cookieB]);
    expect(sName.status).toBe(200);
    expect(sName.body.results).toHaveLength(0);

    expect(
      (await request(app).get(`/api/v1/patients/${pA.id}`).set('Cookie', [cookieB])).status
    ).toBe(404);

    expect(
      (
        await request(app)
          .patch(`/api/v1/patients/${pA.id}`)
          .set('Origin', ORIGIN)
          .set('Cookie', [cookieB])
          .send({ fullName: 'Hacked' })
      ).status
    ).toBe(404);
  });

  test('7. GET /patients/:id returns profile + active alerts ordered HIGH first; invalid uuid -> 400', async () => {
    const { clinic, doctor } = await createClinicWithUsers();
    const docCookie = await loginCookie(doctor.email);

    const created = await request(app)
      .post('/api/v1/patients')
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ fullName: 'Alert Order Patient', phone: '9844455566' });
    const pid = created.body.patient.id;

    await ownerQuery(
      `INSERT INTO medical_alerts (clinic_id, patient_id, type, detail, severity, is_active, created_by)
       VALUES
         ($1, $2, 'ASTHMA', 'Mild', 'LOW', true, $3),
         ($1, $2, 'DRUG_ALLERGY', 'Penicillin', 'HIGH', true, $3),
         ($1, $2, 'DIABETES', 'Type 2', 'MEDIUM', true, $3),
         ($1, $2, 'HYPERTENSION', 'Old', 'HIGH', false, $3)`,
      [clinic.id, pid, doctor.id]
    );

    const res = await request(app).get(`/api/v1/patients/${pid}`).set('Cookie', [docCookie]);
    expect(res.status).toBe(200);
    expect(res.body.patient.id).toBe(pid);
    expect(res.body.patient.updatedAt).toBeDefined();
    expect(res.body.alerts.map((a) => a.severity)).toEqual(['HIGH', 'MEDIUM', 'LOW']);

    expect(
      (await request(app).get('/api/v1/patients/not-a-uuid').set('Cookie', [docCookie])).status
    ).toBe(400);
  });

  test('8. PATCH updates only provided fields, updated_at changes, rejects regNo/empty/null fullName', async () => {
    const { assistant } = await createClinicWithUsers();
    const asstCookie = await loginCookie(assistant.email);

    const created = await request(app)
      .post('/api/v1/patients')
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({ fullName: 'Before Edit', dob: '1990-01-01', sex: 'F', phone: '9855566677', address: 'Old' });
    const pid = created.body.patient.id;

    const patched = await request(app)
      .patch(`/api/v1/patients/${pid}`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({ address: null, fullName: 'After Edit' });
    expect(patched.status).toBe(200);
    expect(patched.body.patient.fullName).toBe('After Edit');
    expect(patched.body.patient.address).toBeNull();
    expect(patched.body.patient.dob).toBe('1990-01-01');
    expect(new Date(patched.body.patient.updatedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(created.body.patient.createdAt).getTime()
    );

    for (const bad of [{ regNo: 'DN-2026-0001' }, {}, { fullName: null }, { phone: null }]) {
      expect(
        (
          await request(app)
            .patch(`/api/v1/patients/${pid}`)
            .set('Origin', ORIGIN)
            .set('Cookie', [asstCookie])
            .send(bad)
        ).status
      ).toBe(400);
    }
  });

  test('9. audit rows recorded for create, search (no PII), view, update', async () => {
    const { clinic, assistant } = await createClinicWithUsers();
    const asstCookie = await loginCookie(assistant.email);

    const created = await request(app)
      .post('/api/v1/patients')
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({ fullName: 'Audit Check Patient', phone: '9866677788' });
    const pid = created.body.patient.id;

    await request(app)
      .get('/api/v1/patients')
      .query({ name: 'Audit Check' })
      .set('Cookie', [asstCookie]);

    await request(app).get(`/api/v1/patients/${pid}`).set('Cookie', [asstCookie]);

    await request(app)
      .patch(`/api/v1/patients/${pid}`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .send({ address: 'New Address' });

    const audits = (
      await ownerQuery(
        `SELECT action, actor_id, actor_role, patient_id, metadata, ip
         FROM audit_logs WHERE clinic_id = $1 AND actor_id = $2 ORDER BY id ASC`,
        [clinic.id, assistant.id]
      )
    ).rows;

    const actions = audits.map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining(['PATIENT_CREATE', 'PATIENT_SEARCH', 'PATIENT_VIEW', 'PATIENT_UPDATE'])
    );

    const searchAudit = audits.find((a) => a.action === 'PATIENT_SEARCH');
    expect(searchAudit.patient_id).toBeNull();
    expect(searchAudit.metadata).toEqual({ by: 'name', resultCount: 1 });
    expect(JSON.stringify(searchAudit.metadata)).not.toContain('Audit Check');
    expect(JSON.stringify(searchAudit.metadata)).not.toContain('9866677788');
    expect(searchAudit.ip).not.toBeNull();

    const updateAudit = audits.find((a) => a.action === 'PATIENT_UPDATE');
    expect(updateAudit.patient_id).toBe(pid);
    expect(updateAudit.metadata).toEqual({ fields: ['address'] });
  });

  test('10. atomic audit: if writeAudit throws during PATIENT_VIEW, request returns 500 with no patient data', async () => {
    const { doctor } = await createClinicWithUsers();
    const docCookie = await loginCookie(doctor.email);

    const created = await request(app)
      .post('/api/v1/patients')
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ fullName: 'Atomic Audit Patient', phone: '9877788899' });
    const pid = created.body.patient.id;

    failNextAudit = true;
    try {
      const res = await request(app).get(`/api/v1/patients/${pid}`).set('Cookie', [docCookie]);
      expect(res.status).toBe(500);
      expect(res.body.patient).toBeUndefined();
      expect(res.body.error.code).toBe('INTERNAL');
    } finally {
      failNextAudit = false;
    }
  });
});
