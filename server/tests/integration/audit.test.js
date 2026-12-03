import crypto from 'node:crypto';
import request from 'supertest';
import { app } from '../../src/app.js';
import { closePool } from '../../src/db/pool.js';
import { withTenant } from '../../src/db/withTenant.js';
import { hashPassword } from '../../src/utils/password.js';
import { closeOwnerPool, ownerQuery } from '../helpers/db.js';

const ORIGIN = 'http://localhost:5173';
const PASS = 'AuditTestPass!2026';
let passwordHash;

beforeAll(async () => {
  passwordHash = await hashPassword(PASS);
});

afterAll(async () => {
  await closePool();
  await closeOwnerPool();
});

async function createClinicSetup(label) {
  const tag = crypto.randomUUID().slice(0, 8);
  const clinic = (
    await ownerQuery('INSERT INTO clinics (name) VALUES ($1) RETURNING id', [`Audit Clinic ${label} ${tag}`])
  ).rows[0];
  const doctor = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, 'Dr. Audit', 'DOCTOR', $3) RETURNING id, email`,
      [clinic.id, `doc-au-${tag}@example.test`, passwordHash]
    )
  ).rows[0];
  const assistant = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, 'Asst Audit', 'ASSISTANT', $3) RETURNING id, email`,
      [clinic.id, `asst-au-${tag}@example.test`, passwordHash]
    )
  ).rows[0];
  const patient = (
    await ownerQuery(
      `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
       VALUES ($1, 'Audit Patient', '+919855511122', $2) RETURNING id, reg_no`,
      [clinic.id, doctor.id]
    )
  ).rows[0];
  return { clinic, doctor, assistant, patient };
}

async function loginAgent(email) {
  const agent = request.agent(app);
  const res = await agent
    .post('/api/v1/auth/login')
    .set('Origin', ORIGIN)
    .send({ email, password: PASS });
  expect(res.status).toBe(200);
  return agent;
}

describe('Audit Logs API + RLS + Immutability', () => {
  test('DOCTOR lists clinic audit logs with joined actor/patient and keyset pagination', async () => {
    const setup = await createClinicSetup('A');
    const docAgent = await loginAgent(setup.doctor.email);

    // Generate multiple audit events
    await docAgent.get(`/api/v1/patients/${setup.patient.id}`);
    await docAgent
      .post(`/api/v1/patients/${setup.patient.id}/teeth/36/events`)
      .set('Origin', ORIGIN)
      .send({ status: 'CARIES', note: 'Audit tooth test' });

    const page1 = await docAgent.get('/api/v1/audit-logs?limit=2');
    expect(page1.status).toBe(200);
    expect(page1.body.logs).toHaveLength(2);
    expect(page1.body.nextBeforeId).toBeTruthy();

    const first = page1.body.logs[0];
    expect(first.action).toBe('TOOTH_EVENT_CREATE');
    expect(first.actorName).toBe('Dr. Audit');
    expect(first.patientId).toBe(setup.patient.id);
    expect(first.patientRegNo).toBe(setup.patient.reg_no);

    const page2 = await docAgent.get(
      `/api/v1/audit-logs?limit=2&beforeId=${page1.body.nextBeforeId}`
    );
    expect(page2.status).toBe(200);
    expect(page2.body.logs.length).toBeGreaterThanOrEqual(1);
    expect(BigInt(page2.body.logs[0].id) < BigInt(page1.body.logs[1].id)).toBe(true);
  });

  test('filters by patientId and action, and isolates tenants', async () => {
    const clinicA = await createClinicSetup('FilterA');
    const clinicB = await createClinicSetup('FilterB');

    const docA = await loginAgent(clinicA.doctor.email);
    const docB = await loginAgent(clinicB.doctor.email);

    await docA
      .post(`/api/v1/patients/${clinicA.patient.id}/teeth/11/events`)
      .set('Origin', ORIGIN)
      .send({ status: 'FILLED' });

    const filtered = await docA.get(
      `/api/v1/audit-logs?patientId=${clinicA.patient.id}&action=TOOTH_EVENT_CREATE`
    );
    expect(filtered.status).toBe(200);
    expect(filtered.body.logs).toHaveLength(1);
    expect(filtered.body.logs[0].action).toBe('TOOTH_EVENT_CREATE');
    expect(filtered.body.logs[0].patientId).toBe(clinicA.patient.id);

    // Clinic B DOCTOR must never see Clinic A's audit logs
    const bLogs = await docB.get(`/api/v1/audit-logs?patientId=${clinicA.patient.id}`);
    expect(bLogs.status).toBe(200);
    expect(bLogs.body.logs).toHaveLength(0);
  });

  test('RBAC + RLS defense in depth blocks ASSISTANT and enforces append-only immutability', async () => {
    const setup = await createClinicSetup('RBAC');
    const asstAgent = await loginAgent(setup.assistant.email);

    const res = await asstAgent.get('/api/v1/audit-logs');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');

    // Direct DB query as ASSISTANT sees 0 rows due to doctor_reads_audit RLS policy
    const directRows = await withTenant(
      { clinicId: setup.clinic.id, role: 'ASSISTANT' },
      async (client) => {
        const { rows } = await client.query('SELECT id FROM audit_logs');
        return rows;
      }
    );
    expect(directRows).toHaveLength(0);

    // Immutability: UPDATE and DELETE fail even as DOCTOR
    await expect(
      withTenant({ clinicId: setup.clinic.id, role: 'DOCTOR' }, async (client) => {
        await client.query("UPDATE audit_logs SET action = 'TAMPERED'");
      })
    ).rejects.toThrow();

    await expect(
      withTenant({ clinicId: setup.clinic.id, role: 'DOCTOR' }, async (client) => {
        await client.query('DELETE FROM audit_logs');
      })
    ).rejects.toThrow();
  });
});
