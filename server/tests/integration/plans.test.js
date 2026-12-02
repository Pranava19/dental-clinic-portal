import crypto from 'node:crypto';
import request from 'supertest';
import { app } from '../../src/app.js';
import { closePool } from '../../src/db/pool.js';
import { MAX_PAISE } from '../../src/utils/money.js';
import { hashPassword } from '../../src/utils/password.js';
import { closeOwnerPool, ownerQuery } from '../helpers/db.js';

const ORIGIN = 'http://localhost:5173';
const PASS = 'PlansTestPass!2026';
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
    await ownerQuery('INSERT INTO clinics (name) VALUES ($1) RETURNING id', [`Plans Clinic ${tag}`])
  ).rows[0];
  const doctor = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, 'Dr. Plans', 'DOCTOR', $3) RETURNING id, email`,
      [clinic.id, `doc-pl-${tag}@example.test`, passwordHash]
    )
  ).rows[0];
  const assistant = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, 'Asst Plans', 'ASSISTANT', $3) RETURNING id, email`,
      [clinic.id, `asst-pl-${tag}@example.test`, passwordHash]
    )
  ).rows[0];
  const patient = (
    await ownerQuery(
      `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
       VALUES ($1, 'Plan Patient', '+919811100022', $2) RETURNING id`,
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

describe('Treatment Plans & Steps API', () => {
  test('1. DOCTOR creates plan with 3 steps (seq 1,2,3); ASSISTANT gets 403 on all mutations', async () => {
    const { doctor, assistant, patient } = await createClinicSetup();
    const docCookie = await loginCookie(doctor.email);
    const asstCookie = await loginCookie(assistant.email);

    const res = await request(app)
      .post(`/api/v1/patients/${patient.id}/plans`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({
        title: 'Root Canal Therapy',
        diagnosis: 'Irreversible pulpitis #36',
        estimatePaise: 850000,
        steps: [
          { title: 'Access opening & BMP' },
          { title: 'Obturation' },
          { title: 'Crown prep' },
        ],
      });

    expect(res.status).toBe(201);
    expect(res.body.plan.steps.map((s) => s.seq)).toEqual([1, 2, 3]);
    expect(res.body.plan.estimatePaise).toBe(850000);
    expect(res.body.plan.paidPaise).toBe(0);
    expect(res.body.plan.balancePaise).toBe(850000);

    const planId = res.body.plan.id;
    const stepId = res.body.plan.steps[0].id;

    expect(
      (
        await request(app)
          .post(`/api/v1/patients/${patient.id}/plans`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstCookie])
          .send({ title: 'X', estimatePaise: 100, steps: [{ title: 'S1' }] })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .patch(`/api/v1/plans/${planId}`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstCookie])
          .send({ title: 'Updated' })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .post(`/api/v1/plans/${planId}/steps`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstCookie])
          .send({ title: 'Extra' })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .patch(`/api/v1/plan-steps/${stepId}`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstCookie])
          .send({ status: 'DONE' })
      ).status
    ).toBe(403);
  });

  test('2. validation rejects float/negative/oversized estimatePaise, 0 or 21 steps, unknown keys', async () => {
    const { doctor, patient } = await createClinicSetup();
    const docCookie = await loginCookie(doctor.email);

    const badPayloads = [
      { title: 'Plan', estimatePaise: 100.5, steps: [{ title: 'S1' }] },
      { title: 'Plan', estimatePaise: -1, steps: [{ title: 'S1' }] },
      { title: 'Plan', estimatePaise: MAX_PAISE + 1, steps: [{ title: 'S1' }] },
      { title: 'Plan', estimatePaise: 1000, steps: [] },
      {
        title: 'Plan',
        estimatePaise: 1000,
        steps: Array.from({ length: 21 }, (_, i) => ({ title: `S${i}` })),
      },
      { title: 'Plan', estimatePaise: 1000, steps: [{ title: 'S1' }], clinicId: crypto.randomUUID() },
    ];

    for (const payload of badPayloads) {
      const res = await request(app)
        .post(`/api/v1/patients/${patient.id}/plans`)
        .set('Origin', ORIGIN)
        .set('Cookie', [docCookie])
        .send(payload);
      expect(res.status).toBe(400);
    }
  });

  test('3. GET plans shows paidPaise 0 and balancePaise = estimatePaise; ASSISTANT can read', async () => {
    const { doctor, assistant, patient } = await createClinicSetup();
    const docCookie = await loginCookie(doctor.email);
    const asstCookie = await loginCookie(assistant.email);

    await request(app)
      .post(`/api/v1/patients/${patient.id}/plans`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ title: 'Scaling', estimatePaise: 250000, steps: [{ title: 'Sitting 1' }] });

    const res = await request(app)
      .get(`/api/v1/patients/${patient.id}/plans`)
      .set('Cookie', [asstCookie]);
    expect(res.status).toBe(200);
    expect(res.body.plans).toHaveLength(1);
    expect(res.body.plans[0].paidPaise).toBe(0);
    expect(res.body.plans[0].balancePaise).toBe(250000);
  });

  test('4. PATCH plan updates fields; lowering estimate below paid -> 422', async () => {
    const { clinic, doctor, patient } = await createClinicSetup();
    const docCookie = await loginCookie(doctor.email);

    const created = await request(app)
      .post(`/api/v1/patients/${patient.id}/plans`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ title: 'Crown', estimatePaise: 500000, steps: [{ title: 'Prep' }] });
    const planId = created.body.plan.id;

    // Seed a payment as owner to test check_estimate trigger
    await ownerQuery(
      `INSERT INTO payments (clinic_id, patient_id, plan_id, amount_paise, method, idempotency_key, received_by)
       VALUES ($1, $2, $3, 300000, 'UPI', $4, $5)`,
      [clinic.id, patient.id, planId, crypto.randomUUID(), doctor.id]
    );

    const tooLow = await request(app)
      .patch(`/api/v1/plans/${planId}`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ estimatePaise: 200000 });
    expect(tooLow.status).toBe(422);
    expect(tooLow.body.error.code).toBe('BUSINESS_RULE');

    const ok = await request(app)
      .patch(`/api/v1/plans/${planId}`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ status: 'COMPLETED', diagnosis: null });
    expect(ok.status).toBe(200);
    expect(ok.body.plan.status).toBe('COMPLETED');
    expect(ok.body.plan.paidPaise).toBe(300000);
    expect(ok.body.plan.balancePaise).toBe(200000);
  });

  test('5. POST step appends seq, enforces 30-step cap (422), and handles concurrent POST steps', async () => {
    const { doctor, patient } = await createClinicSetup();
    const docCookie = await loginCookie(doctor.email);

    const created = await request(app)
      .post(`/api/v1/patients/${patient.id}/plans`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({
        title: 'Multi-step',
        estimatePaise: 100000,
        steps: Array.from({ length: 20 }, (_, i) => ({ title: `S${i + 1}` })),
      });
    const planId = created.body.plan.id;

    // Two concurrent POST steps -> distinct seq (21, 22)
    const [rA, rB] = await Promise.all([
      request(app)
        .post(`/api/v1/plans/${planId}/steps`)
        .set('Origin', ORIGIN)
        .set('Cookie', [docCookie])
        .send({ title: 'Concurrent A' }),
      request(app)
        .post(`/api/v1/plans/${planId}/steps`)
        .set('Origin', ORIGIN)
        .set('Cookie', [docCookie])
        .send({ title: 'Concurrent B' }),
    ]);
    expect(rA.status).toBe(201);
    expect(rB.status).toBe(201);
    expect(new Set([rA.body.step.seq, rB.body.step.seq])).toEqual(new Set([21, 22]));

    // Fill up to 30
    for (let i = 23; i <= 30; i += 1) {
      const r = await request(app)
        .post(`/api/v1/plans/${planId}/steps`)
        .set('Origin', ORIGIN)
        .set('Cookie', [docCookie])
        .send({ title: `S${i}` });
      expect(r.status).toBe(201);
    }

    // 31st -> 422
    const overCap = await request(app)
      .post(`/api/v1/plans/${planId}/steps`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ title: 'S31' });
    expect(overCap.status).toBe(422);
  });

  test('6. PATCH step status DONE works; cross-tenant gets 404 on all endpoints', async () => {
    const a = await createClinicSetup();
    const b = await createClinicSetup();
    const docA = await loginCookie(a.doctor.email);
    const docB = await loginCookie(b.doctor.email);

    const created = await request(app)
      .post(`/api/v1/patients/${a.patient.id}/plans`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docA])
      .send({ title: 'Tenant Plan', estimatePaise: 100000, steps: [{ title: 'Step 1' }] });
    const planId = created.body.plan.id;
    const stepId = created.body.plan.steps[0].id;

    const patchedStep = await request(app)
      .patch(`/api/v1/plan-steps/${stepId}`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docA])
      .send({ status: 'DONE' });
    expect(patchedStep.status).toBe(200);
    expect(patchedStep.body.step.status).toBe('DONE');

    expect((await request(app).get(`/api/v1/patients/${a.patient.id}/plans`).set('Cookie', [docB])).status).toBe(404);
    expect(
      (
        await request(app)
          .patch(`/api/v1/plans/${planId}`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docB])
          .send({ title: 'Hack' })
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .post(`/api/v1/plans/${planId}/steps`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docB])
          .send({ title: 'Hack' })
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .patch(`/api/v1/plan-steps/${stepId}`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docB])
          .send({ status: 'DONE' })
      ).status
    ).toBe(404);
  });

  test('7. audit rows exist with patient_id, non-null ip, and no title/diagnosis text in metadata', async () => {
    const { clinic, doctor, patient } = await createClinicSetup();
    const docCookie = await loginCookie(doctor.email);

    const created = await request(app)
      .post(`/api/v1/patients/${patient.id}/plans`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({
        title: 'SecretSensitiveTitle',
        diagnosis: 'SecretSensitiveDiagnosis',
        estimatePaise: 100000,
        steps: [{ title: 'Step 1' }],
      });
    const planId = created.body.plan.id;
    const stepId = created.body.plan.steps[0].id;

    await request(app).get(`/api/v1/patients/${patient.id}/plans`).set('Cookie', [docCookie]);
    await request(app)
      .patch(`/api/v1/plans/${planId}`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ title: 'NewTitle' });
    await request(app)
      .post(`/api/v1/plans/${planId}/steps`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ title: 'Step 2' });
    await request(app)
      .patch(`/api/v1/plan-steps/${stepId}`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ status: 'DONE' });

    const audits = (
      await ownerQuery(
        'SELECT action, patient_id, metadata, ip FROM audit_logs WHERE clinic_id = $1 AND patient_id = $2',
        [clinic.id, patient.id]
      )
    ).rows;

    const actions = audits.map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'PLAN_CREATE',
        'PLANS_VIEW',
        'PLAN_UPDATE',
        'PLAN_STEP_ADD',
        'PLAN_STEP_UPDATE',
      ])
    );

    for (const row of audits) {
      expect(row.ip).not.toBeNull();
      expect(JSON.stringify(row.metadata)).not.toContain('SecretSensitiveTitle');
      expect(JSON.stringify(row.metadata)).not.toContain('SecretSensitiveDiagnosis');
    }
  });
});
