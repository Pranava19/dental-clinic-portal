export async function findPaymentByIdempotencyKey(client, idempotencyKey) {
  const { rows } = await client.query(
    `SELECT id, patient_id, plan_id, visit_id, amount_paise, method, reverses_id, received_by, paid_at
     FROM payments
     WHERE idempotency_key = $1`,
    [idempotencyKey]
  );
  return rows[0] || null;
}

export async function findPlanForPayment(client, planId) {
  const { rows } = await client.query(
    'SELECT id, patient_id, status FROM treatment_plans WHERE id = $1',
    [planId]
  );
  return rows[0] || null;
}

export async function visitBelongsToPatient(client, visitId, patientId) {
  const { rows } = await client.query(
    'SELECT 1 FROM visits WHERE id = $1 AND patient_id = $2',
    [visitId, patientId]
  );
  return rows.length > 0;
}

export async function insertPayment(
  client,
  { patientId, planId, visitId = null, amountPaise, method, idempotencyKey, receivedBy }
) {
  const { rows } = await client.query(
    `INSERT INTO payments (patient_id, plan_id, visit_id, amount_paise, method, idempotency_key, received_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, patient_id, plan_id, visit_id, amount_paise, method, reverses_id, received_by, paid_at`,
    [patientId, planId, visitId, amountPaise, method, idempotencyKey, receivedBy]
  );
  return rows[0];
}

export async function findPlanBalance(client, planId) {
  const { rows } = await client.query(
    `SELECT estimate_paise, paid_paise, balance_paise
     FROM v_plan_balances
     WHERE plan_id = $1`,
    [planId]
  );
  return rows[0] || null;
}

export async function findPaymentById(client, paymentId) {
  const { rows } = await client.query(
    `SELECT id, patient_id, plan_id, visit_id, amount_paise, method, reverses_id, received_by, paid_at
     FROM payments
     WHERE id = $1`,
    [paymentId]
  );
  return rows[0] || null;
}

export async function reversalExists(client, paymentId) {
  const { rows } = await client.query(
    'SELECT 1 FROM payments WHERE reverses_id = $1',
    [paymentId]
  );
  return rows.length > 0;
}

export async function insertReversal(
  client,
  { patientId, planId, visitId = null, amountPaise, method, reversesId, idempotencyKey, receivedBy }
) {
  const { rows } = await client.query(
    `INSERT INTO payments (patient_id, plan_id, visit_id, amount_paise, method, reverses_id, idempotency_key, received_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, patient_id, plan_id, visit_id, amount_paise, method, reverses_id, received_by, paid_at`,
    [patientId, planId, visitId, amountPaise, method, reversesId, idempotencyKey, receivedBy]
  );
  return rows[0];
}

export async function listPaymentsByPlan(client, planId) {
  const { rows } = await client.query(
    `SELECT p.id, p.visit_id, p.amount_paise, p.method, p.reverses_id, p.received_by, p.paid_at,
            EXISTS (SELECT 1 FROM payments r WHERE r.reverses_id = p.id) AS reversed
     FROM payments p
     WHERE p.plan_id = $1
     ORDER BY p.paid_at ASC, p.id ASC`,
    [planId]
  );
  return rows;
}
