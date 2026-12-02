export async function patientExists(client, patientId) {
  const { rows } = await client.query('SELECT 1 FROM patients WHERE id = $1', [patientId]);
  return rows.length > 0;
}

export async function findPlansWithBalancesByPatient(client, patientId) {
  const { rows } = await client.query(
    `SELECT t.id, t.patient_id, t.title, t.diagnosis, t.status,
            b.estimate_paise, b.paid_paise, b.balance_paise, t.created_at
     FROM treatment_plans t
     JOIN v_plan_balances b ON b.plan_id = t.id AND b.clinic_id = t.clinic_id
     WHERE t.patient_id = $1
     ORDER BY t.created_at DESC, t.id DESC`,
    [patientId]
  );
  return rows;
}

export async function findPlanWithBalanceById(client, planId) {
  const { rows } = await client.query(
    `SELECT t.id, t.patient_id, t.title, t.diagnosis, t.status,
            b.estimate_paise, b.paid_paise, b.balance_paise, t.created_at
     FROM treatment_plans t
     JOIN v_plan_balances b ON b.plan_id = t.id AND b.clinic_id = t.clinic_id
     WHERE t.id = $1`,
    [planId]
  );
  return rows[0] || null;
}

export async function findStepsByPlanIds(client, planIds) {
  if (planIds.length === 0) return [];
  const { rows } = await client.query(
    `SELECT id, plan_id, seq, title, status
     FROM plan_steps
     WHERE plan_id = ANY($1::uuid[])
     ORDER BY seq ASC`,
    [planIds]
  );
  return rows;
}

export async function insertPlan(
  client,
  { patientId, title, diagnosis = null, estimatePaise, createdBy }
) {
  const { rows } = await client.query(
    `INSERT INTO treatment_plans (patient_id, title, diagnosis, estimate_paise, created_by)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, patient_id, title, diagnosis, status, estimate_paise, created_at`,
    [patientId, title, diagnosis, estimatePaise, createdBy]
  );
  return rows[0];
}

export async function insertPlanStep(client, { planId, seq, title }) {
  const { rows } = await client.query(
    `INSERT INTO plan_steps (plan_id, seq, title)
     VALUES ($1, $2, $3)
     RETURNING id, plan_id, seq, title, status`,
    [planId, seq, title]
  );
  return rows[0];
}

const PLAN_COLUMN_MAP = {
  title: 'title',
  diagnosis: 'diagnosis',
  estimatePaise: 'estimate_paise',
  status: 'status',
};

export async function updatePlanById(client, planId, fields) {
  const setClauses = [];
  const values = [];

  for (const [key, val] of Object.entries(fields)) {
    const col = PLAN_COLUMN_MAP[key];
    if (!col) continue;
    values.push(val);
    setClauses.push(`${col} = $${values.length}`);
  }

  if (setClauses.length === 0) return null;

  values.push(planId);
  const { rows } = await client.query(
    `UPDATE treatment_plans
     SET ${setClauses.join(', ')}
     WHERE id = $${values.length}
     RETURNING id, patient_id`,
    values
  );
  return rows[0] || null;
}

export async function lockPlanForUpdate(client, planId) {
  const { rows } = await client.query(
    'SELECT id, patient_id FROM treatment_plans WHERE id = $1 FOR UPDATE',
    [planId]
  );
  return rows[0] || null;
}

export async function getPlanStepStats(client, planId) {
  const { rows } = await client.query(
    'SELECT COALESCE(MAX(seq), 0)::int AS max_seq, COUNT(*)::int AS cnt FROM plan_steps WHERE plan_id = $1',
    [planId]
  );
  return rows[0];
}

const STEP_COLUMN_MAP = {
  title: 'title',
  status: 'status',
};

export async function updateStepById(client, stepId, fields) {
  const setClauses = [];
  const values = [];

  for (const [key, val] of Object.entries(fields)) {
    const col = STEP_COLUMN_MAP[key];
    if (!col) continue;
    values.push(val);
    setClauses.push(`${col} = $${values.length}`);
  }

  if (setClauses.length === 0) return null;

  values.push(stepId);
  const { rows } = await client.query(
    `UPDATE plan_steps
     SET ${setClauses.join(', ')}
     WHERE id = $${values.length}
     RETURNING id, plan_id, seq, title, status`,
    values
  );
  return rows[0] || null;
}

export async function findPlanPatientId(client, planId) {
  const { rows } = await client.query(
    'SELECT patient_id FROM treatment_plans WHERE id = $1',
    [planId]
  );
  return rows[0]?.patient_id || null;
}
