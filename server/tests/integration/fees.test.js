import crypto from 'node:crypto';
import request from 'supertest';
import { app } from '../../src/app.js';
import { closePool } from '../../src/db/pool.js';
import { withTenant } from '../../src/db/withTenant.js';
import { hashPassword } from '../../src/utils/password.js';
import { closeOwnerPool, ownerQuery } from '../helpers/db.js';

const ORIGIN = 'http://localhost:5173';
const PASS = 'FeesTestPass!2026';
let passwordHash;

beforeAll(async () => {
  passwordHash = await hashPassword(PASS);
});

afterAll(async () => {
  await closePool();
  await closeOwnerPool();
});

async function createClinicSetup({ estimatePaise = 100000 } = {}) {
  const tag = crypto.randomUUID().slice(0, 8);
  const clinic = (
    await ownerQuery('INSERT INTO clinics (name) VALUES ($1) RETURNING id', [`Fees Clinic ${tag}`])
  ).rows[0];
  const doctor = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, 'Dr. Fees', 'DOCTOR', $3) RETURNING id, email`,
      [clinic.id, `doc-fe-${tag}@example.test`, passwordHash]
    )
  ).rows[0];
  const assistant = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, 'Asst Fees', 'ASSISTANT', $3) RETURNING id, email`,
      [clinic.id, `asst-fe-${tag}@example.test`, passwordHash]
    )
  ).rows[0];
  const patient = (
    await ownerQuery(
      `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
       VALUES ($1, 'Fees Patient', '+919833300055', $2) RETURNING id`,
      [clinic.id, doctor.id]
    )
  ).rows[0];
  const plan = (
    await ownerQuery(
      `INSERT INTO treatment_plans (clinic_id, patient_id, title, estimate_paise, created_by)
       VALUES ($1, $2, 'Fees Plan', $3, $4) RETURNING id`,
      [clinic.id, patient.id, estimatePaise, doctor.id]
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

function makeRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('Payments ledger & reversals', () => {
  test('1. DOCTOR and ASSISTANT record payments; balance matches in POST and GET plans', async () => {
    const { doctor, assistant, patient, plan } = await createClinicSetup({ estimatePaise: 500000 });
    const docCookie = await loginCookie(doctor.email);
    const asstCookie = await loginCookie(assistant.email);

    const p1 = await request(app)
      .post(`/api/v1/plans/${plan.id}/payments`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ amountPaise: 150000, method: 'CASH' });
    expect(p1.status).toBe(201);
    expect(p1.body.balance).toEqual({
      estimatePaise: 500000,
      paidPaise: 150000,
      balancePaise: 350000,
    });

    const p2 = await request(app)
      .post(`/api/v1/plans/${plan.id}/payments`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ amountPaise: 100000, method: 'UPI' });
    expect(p2.status).toBe(201);
    expect(p2.body.balance.balancePaise).toBe(250000);

    const plansRes = await request(app)
      .get(`/api/v1/patients/${patient.id}/plans`)
      .set('Cookie', [asstCookie]);
    expect(plansRes.status).toBe(200);
    expect(plansRes.body.plans[0].paidPaise).toBe(250000);
    expect(plansRes.body.plans[0].balancePaise).toBe(250000);
  });

  test('2. overpay -> 422; exact full payment accepted; further 1 paisa -> 422', async () => {
    const { assistant, plan } = await createClinicSetup({ estimatePaise: 100000 });
    const asstCookie = await loginCookie(assistant.email);

    expect(
      (
        await request(app)
          .post(`/api/v1/plans/${plan.id}/payments`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstCookie])
          .set('Idempotency-Key', crypto.randomUUID())
          .send({ amountPaise: 100001, method: 'CARD' })
      ).status
    ).toBe(422);

    const full = await request(app)
      .post(`/api/v1/plans/${plan.id}/payments`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ amountPaise: 100000, method: 'CARD' });
    expect(full.status).toBe(201);
    expect(full.body.balance.balancePaise).toBe(0);

    expect(
      (
        await request(app)
          .post(`/api/v1/plans/${plan.id}/payments`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstCookie])
          .set('Idempotency-Key', crypto.randomUUID())
          .send({ amountPaise: 1, method: 'CASH' })
      ).status
    ).toBe(422);
  });

  test('3. idempotency: replay returns 200 with header + 1 row; mismatch -> 409; bad/missing key -> 400; replay after full pay works', async () => {
    const { assistant, plan } = await createClinicSetup({ estimatePaise: 100000 });
    const asstCookie = await loginCookie(assistant.email);
    const key1 = crypto.randomUUID();

    // Missing & non-UUID header -> 400
    expect(
      (
        await request(app)
          .post(`/api/v1/plans/${plan.id}/payments`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstCookie])
          .send({ amountPaise: 50000, method: 'UPI' })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post(`/api/v1/plans/${plan.id}/payments`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstCookie])
          .set('Idempotency-Key', 'not-a-uuid')
          .send({ amountPaise: 50000, method: 'UPI' })
      ).status
    ).toBe(400);

    const first = await request(app)
      .post(`/api/v1/plans/${plan.id}/payments`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .set('Idempotency-Key', key1)
      .send({ amountPaise: 50000, method: 'UPI' });
    expect(first.status).toBe(201);

    const replay1 = await request(app)
      .post(`/api/v1/plans/${plan.id}/payments`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .set('Idempotency-Key', key1.toUpperCase())
      .send({ amountPaise: 50000, method: 'UPI' });
    expect(replay1.status).toBe(200);
    expect(replay1.headers['idempotent-replayed']).toBe('true');
    expect(replay1.body.payment.id).toBe(first.body.payment.id);

    // Same key, different amount -> 409 IDEMPOTENCY_KEY_REUSED
    const mismatch = await request(app)
      .post(`/api/v1/plans/${plan.id}/payments`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .set('Idempotency-Key', key1)
      .send({ amountPaise: 60000, method: 'UPI' });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // Pay remaining 50000 so plan is fully paid
    const second = await request(app)
      .post(`/api/v1/plans/${plan.id}/payments`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ amountPaise: 50000, method: 'CASH' });
    expect(second.status).toBe(201);

    // Replay of first key AFTER plan is fully paid still returns 200
    const replayAfterFull = await request(app)
      .post(`/api/v1/plans/${plan.id}/payments`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .set('Idempotency-Key', key1)
      .send({ amountPaise: 50000, method: 'UPI' });
    expect(replayAfterFull.status).toBe(200);
    expect(replayAfterFull.headers['idempotent-replayed']).toBe('true');

    const dbRows = (await ownerQuery('SELECT id FROM payments WHERE plan_id = $1', [plan.id])).rows;
    expect(dbRows).toHaveLength(2);
  });

  test('4. concurrency: 10 parallel payments of 30000 on 100000 -> 3 succeed, 7 fail 422; 5 parallel same-key -> 1x201, 4x200', async () => {
    const s1 = await createClinicSetup({ estimatePaise: 100000 });
    const c1 = await loginCookie(s1.assistant.email);

    const ten = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app)
          .post(`/api/v1/plans/${s1.plan.id}/payments`)
          .set('Origin', ORIGIN)
          .set('Cookie', [c1])
          .set('Idempotency-Key', crypto.randomUUID())
          .send({ amountPaise: 30000, method: 'UPI' })
      )
    );
    expect(ten.filter((r) => r.status === 201)).toHaveLength(3);
    expect(ten.filter((r) => r.status === 422)).toHaveLength(7);

    const bal = (
      await ownerQuery('SELECT paid_paise FROM v_plan_balances WHERE plan_id = $1', [s1.plan.id])
    ).rows[0].paid_paise;
    expect(Number(bal)).toBe(90000);

    const s2 = await createClinicSetup({ estimatePaise: 100000 });
    const c2 = await loginCookie(s2.assistant.email);
    const sharedKey = crypto.randomUUID();
    const five = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app)
          .post(`/api/v1/plans/${s2.plan.id}/payments`)
          .set('Origin', ORIGIN)
          .set('Cookie', [c2])
          .set('Idempotency-Key', sharedKey)
          .send({ amountPaise: 25000, method: 'CASH' })
      )
    );
    expect(five.filter((r) => r.status === 201)).toHaveLength(1);
    expect(five.filter((r) => r.status === 200)).toHaveLength(4);
    const ledgerCount = (
      await ownerQuery('SELECT count(*)::int AS cnt FROM payments WHERE plan_id = $1', [s2.plan.id])
    ).rows[0].cnt;
    expect(ledgerCount).toBe(1);
  });

  test('5. reversal: DOCTOR reverses, ASSISTANT 403, double/parallel reversal -> 409 ALREADY_REVERSED, reverse-a-reversal -> 422, cross-tenant -> 404', async () => {
    const a = await createClinicSetup({ estimatePaise: 200000 });
    const b = await createClinicSetup({ estimatePaise: 200000 });
    const docA = await loginCookie(a.doctor.email);
    const asstA = await loginCookie(a.assistant.email);
    const docB = await loginCookie(b.doctor.email);

    const pRes = await request(app)
      .post(`/api/v1/plans/${a.plan.id}/payments`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstA])
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ amountPaise: 80000, method: 'UPI' });
    const payId = pRes.body.payment.id;

    // ASSISTANT 403
    expect(
      (
        await request(app)
          .post(`/api/v1/payments/${payId}/reversal`)
          .set('Origin', ORIGIN)
          .set('Cookie', [asstA])
          .send({ reasonCode: 'DATA_ENTRY_ERROR' })
      ).status
    ).toBe(403);

    // Invalid reasonCode or free-text field -> 400
    expect(
      (
        await request(app)
          .post(`/api/v1/payments/${payId}/reversal`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docA])
          .send({ reasonCode: 'BAD_REASON' })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post(`/api/v1/payments/${payId}/reversal`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docA])
          .send({ reasonCode: 'OTHER', reason: 'free text' })
      ).status
    ).toBe(400);

    // Other tenant -> 404
    expect(
      (
        await request(app)
          .post(`/api/v1/payments/${payId}/reversal`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docB])
          .send({ reasonCode: 'OTHER' })
      ).status
    ).toBe(404);

    // DOCTOR reverses
    const rev = await request(app)
      .post(`/api/v1/payments/${payId}/reversal`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docA])
      .send({ reasonCode: 'DATA_ENTRY_ERROR' });
    expect(rev.status).toBe(201);
    expect(rev.body.payment.amountPaise).toBe(-80000);
    expect(rev.body.balance.balancePaise).toBe(200000);

    // Sequential double reversal -> 409 ALREADY_REVERSED
    const dup = await request(app)
      .post(`/api/v1/payments/${payId}/reversal`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docA])
      .send({ reasonCode: 'DUPLICATE' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('ALREADY_REVERSED');

    // Reversing a reversal -> 422
    expect(
      (
        await request(app)
          .post(`/api/v1/payments/${rev.body.payment.id}/reversal`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docA])
          .send({ reasonCode: 'OTHER' })
      ).status
    ).toBe(422);

    // 4 parallel reversals of a fresh payment -> 1x 201, 3x 409
    const p2 = await request(app)
      .post(`/api/v1/plans/${a.plan.id}/payments`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docA])
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ amountPaise: 50000, method: 'CASH' });
    const four = await Promise.all(
      Array.from({ length: 4 }, () =>
        request(app)
          .post(`/api/v1/payments/${p2.body.payment.id}/reversal`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docA])
          .send({ reasonCode: 'REFUND' })
      )
    );
    expect(four.filter((r) => r.status === 201)).toHaveLength(1);
    expect(four.filter((r) => r.status === 409)).toHaveLength(3);
  });

  test('6. cancelled plan rejects payments (422); visitId of another patient -> 422; own visitId accepted', async () => {
    const { clinic, doctor, patient, plan } = await createClinicSetup({ estimatePaise: 100000 });
    const docCookie = await loginCookie(doctor.email);

    const ownVisit = (
      await ownerQuery(
        'INSERT INTO visits (clinic_id, patient_id, created_by) VALUES ($1, $2, $3) RETURNING id',
        [clinic.id, patient.id, doctor.id]
      )
    ).rows[0];
    const otherPatient = (
      await ownerQuery(
        `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
         VALUES ($1, 'Other P', '+919833300066', $2) RETURNING id`,
        [clinic.id, doctor.id]
      )
    ).rows[0];
    const otherVisit = (
      await ownerQuery(
        'INSERT INTO visits (clinic_id, patient_id, created_by) VALUES ($1, $2, $3) RETURNING id',
        [clinic.id, otherPatient.id, doctor.id]
      )
    ).rows[0];

    expect(
      (
        await request(app)
          .post(`/api/v1/plans/${plan.id}/payments`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docCookie])
          .set('Idempotency-Key', crypto.randomUUID())
          .send({ amountPaise: 10000, method: 'CASH', visitId: otherVisit.id })
      ).status
    ).toBe(422);

    expect(
      (
        await request(app)
          .post(`/api/v1/plans/${plan.id}/payments`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docCookie])
          .set('Idempotency-Key', crypto.randomUUID())
          .send({ amountPaise: 10000, method: 'CASH', visitId: ownVisit.id })
      ).status
    ).toBe(201);

    await ownerQuery("UPDATE treatment_plans SET status = 'CANCELLED' WHERE id = $1", [plan.id]);
    expect(
      (
        await request(app)
          .post(`/api/v1/plans/${plan.id}/payments`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docCookie])
          .set('Idempotency-Key', crypto.randomUUID())
          .send({ amountPaise: 10000, method: 'CASH' })
      ).status
    ).toBe(422);
  });

  test('7. estimate lowering below paid -> 422 via API; after reversal lowering succeeds', async () => {
    const { doctor, plan } = await createClinicSetup({ estimatePaise: 500000 });
    const docCookie = await loginCookie(doctor.email);

    const p1 = await request(app)
      .post(`/api/v1/plans/${plan.id}/payments`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ amountPaise: 300000, method: 'UPI' });
    expect(p1.status).toBe(201);

    expect(
      (
        await request(app)
          .patch(`/api/v1/plans/${plan.id}`)
          .set('Origin', ORIGIN)
          .set('Cookie', [docCookie])
          .send({ estimatePaise: 200000 })
      ).status
    ).toBe(422);

    await request(app)
      .post(`/api/v1/payments/${p1.body.payment.id}/reversal`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ reasonCode: 'DATA_ENTRY_ERROR' });

    const lowered = await request(app)
      .patch(`/api/v1/plans/${plan.id}`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ estimatePaise: 200000 });
    expect(lowered.status).toBe(200);
    expect(lowered.body.plan.estimatePaise).toBe(200000);
  });

  test('8. ledger GET ordered, reversed flags accurate, ASSISTANT can read, cross-tenant 404', async () => {
    const a = await createClinicSetup({ estimatePaise: 300000 });
    const b = await createClinicSetup({ estimatePaise: 300000 });
    const docA = await loginCookie(a.doctor.email);
    const asstA = await loginCookie(a.assistant.email);
    const docB = await loginCookie(b.doctor.email);

    const p1 = await request(app)
      .post(`/api/v1/plans/${a.plan.id}/payments`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstA])
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ amountPaise: 100000, method: 'CASH' });
    const p2 = await request(app)
      .post(`/api/v1/plans/${a.plan.id}/payments`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstA])
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ amountPaise: 50000, method: 'UPI' });
    await request(app)
      .post(`/api/v1/payments/${p1.body.payment.id}/reversal`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docA])
      .send({ reasonCode: 'REFUND' });

    const ledger = await request(app)
      .get(`/api/v1/plans/${a.plan.id}/payments`)
      .set('Cookie', [asstA]);
    expect(ledger.status).toBe(200);
    expect(ledger.body.balance).toEqual({
      estimatePaise: 300000,
      paidPaise: 50000,
      balancePaise: 250000,
    });
    expect(ledger.body.payments).toHaveLength(3);
    expect(ledger.body.payments[0].id).toBe(p1.body.payment.id);
    expect(ledger.body.payments[0].reversed).toBe(true);
    expect(ledger.body.payments[1].id).toBe(p2.body.payment.id);
    expect(ledger.body.payments[1].reversed).toBe(false);
    expect(ledger.body.payments[2].reversesId).toBe(p1.body.payment.id);

    expect(
      (await request(app).get(`/api/v1/plans/${a.plan.id}/payments`).set('Cookie', [docB])).status
    ).toBe(404);
  });

  test('9. invariant test: seeded pseudo-random sequence of ~60 ops preserves 0 <= paid <= estimate', async () => {
    const seedVal = 20261202;
    const rng = makeRng(seedVal);
    const estimatePaise = 500000;
    const { doctor, plan } = await createClinicSetup({ estimatePaise });
    const docCookie = await loginCookie(doctor.email);

    const activePaymentIds = [];
    let opsDone = 0;

    try {
      while (opsDone < 60) {
        const batchSize = 1 + Math.floor(rng() * 4);
        const batch = [];
        for (let i = 0; i < batchSize && opsDone < 60; i += 1, opsDone += 1) {
          const doReverse = activePaymentIds.length > 0 && rng() < 0.3;
          if (doReverse) {
            const idx = Math.floor(rng() * activePaymentIds.length);
            const targetId = activePaymentIds[idx];
            batch.push(
              request(app)
                .post(`/api/v1/payments/${targetId}/reversal`)
                .set('Origin', ORIGIN)
                .set('Cookie', [docCookie])
                .send({ reasonCode: 'OTHER' })
            );
          } else {
            const amt = (1 + Math.floor(rng() * 12)) * 25000;
            batch.push(
              request(app)
                .post(`/api/v1/plans/${plan.id}/payments`)
                .set('Origin', ORIGIN)
                .set('Cookie', [docCookie])
                .set('Idempotency-Key', crypto.randomUUID())
                .send({ amountPaise: amt, method: 'UPI' })
                .then((res) => {
                  if (res.status === 201) activePaymentIds.push(res.body.payment.id);
                  return res;
                })
            );
          }
        }
        await Promise.all(batch);

        const ledgerSum = Number(
          (
            await ownerQuery(
              'SELECT COALESCE(SUM(amount_paise), 0)::bigint AS s FROM payments WHERE plan_id = $1',
              [plan.id]
            )
          ).rows[0].s
        );
        const apiLedger = await request(app)
          .get(`/api/v1/plans/${plan.id}/payments`)
          .set('Cookie', [docCookie]);
        expect(ledgerSum).toBeGreaterThanOrEqual(0);
        expect(ledgerSum).toBeLessThanOrEqual(estimatePaise);
        expect(apiLedger.body.balance.paidPaise).toBe(ledgerSum);
        expect(apiLedger.body.balance.balancePaise).toBe(estimatePaise - ledgerSum);
      }
    } catch (err) {
      throw new Error(`Invariant failed for seed=${seedVal}: ${err.message}`);
    }
  });

  test('10. audit: PAYMENT_CREATE, PAYMENT_REVERSAL, PAYMENTS_VIEW exist; replay writes NO audit row', async () => {
    const { clinic, doctor, assistant, plan } = await createClinicSetup({ estimatePaise: 200000 });
    const docCookie = await loginCookie(doctor.email);
    const asstCookie = await loginCookie(assistant.email);
    const key = crypto.randomUUID();

    const p1 = await request(app)
      .post(`/api/v1/plans/${plan.id}/payments`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .set('Idempotency-Key', key)
      .send({ amountPaise: 40000, method: 'CASH' });

    // Replay
    await request(app)
      .post(`/api/v1/plans/${plan.id}/payments`)
      .set('Origin', ORIGIN)
      .set('Cookie', [asstCookie])
      .set('Idempotency-Key', key)
      .send({ amountPaise: 40000, method: 'CASH' });

    await request(app)
      .post(`/api/v1/payments/${p1.body.payment.id}/reversal`)
      .set('Origin', ORIGIN)
      .set('Cookie', [docCookie])
      .send({ reasonCode: 'DUPLICATE' });

    await request(app).get(`/api/v1/plans/${plan.id}/payments`).set('Cookie', [asstCookie]);

    const audits = (
      await ownerQuery(
        'SELECT action, actor_id, actor_role, patient_id, metadata, ip FROM audit_logs WHERE clinic_id = $1 ORDER BY id ASC',
        [clinic.id]
      )
    ).rows;

    const creates = audits.filter((a) => a.action === 'PAYMENT_CREATE');
    expect(creates).toHaveLength(1);
    expect(creates[0].actor_id).toBe(assistant.id);
    expect(creates[0].actor_role).toBe('ASSISTANT');
    expect(creates[0].ip).not.toBeNull();

    const rev = audits.find((a) => a.action === 'PAYMENT_REVERSAL');
    expect(rev).toBeDefined();
    expect(rev.metadata.reasonCode).toBe('DUPLICATE');
    expect(Object.keys(rev.metadata).sort()).toEqual(['paymentId', 'reasonCode', 'reversalId']);

    expect(audits.some((a) => a.action === 'PAYMENTS_VIEW')).toBe(true);
  });

  test('11. defense in depth via withTenant: ASSISTANT reversal fails 42501; normal payment succeeds; UPDATE/DELETE fail 42501', async () => {
    const { clinic, assistant, patient, plan } = await createClinicSetup({ estimatePaise: 200000 });

    const normal = await withTenant({ clinicId: clinic.id, role: 'ASSISTANT' }, (client) =>
      client.query(
        `INSERT INTO payments (patient_id, plan_id, amount_paise, method, idempotency_key, received_by)
         VALUES ($1, $2, 20000, 'CASH', $3, $4) RETURNING id`,
        [patient.id, plan.id, crypto.randomUUID(), assistant.id]
      )
    );
    const payId = normal.rows[0].id;

    await expect(
      withTenant({ clinicId: clinic.id, role: 'ASSISTANT' }, (client) =>
        client.query(
          `INSERT INTO payments (patient_id, plan_id, amount_paise, method, reverses_id, idempotency_key, received_by)
           VALUES ($1, $2, -20000, 'CASH', $3, $4, $5)`,
          [patient.id, plan.id, payId, crypto.randomUUID(), assistant.id]
        )
      )
    ).rejects.toMatchObject({ code: '42501' });

    await expect(
      withTenant({ clinicId: clinic.id, role: 'DOCTOR' }, (client) =>
        client.query("UPDATE payments SET method = 'UPI' WHERE id = $1", [payId])
      )
    ).rejects.toMatchObject({ code: '42501' });

    await expect(
      withTenant({ clinicId: clinic.id, role: 'DOCTOR' }, (client) =>
        client.query('DELETE FROM payments WHERE id = $1', [payId])
      )
    ).rejects.toMatchObject({ code: '42501' });
  });
});
