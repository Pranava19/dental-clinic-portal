export async function getClinicToday(client, timezone) {
  const { rows } = await client.query(
    "SELECT to_char((now() AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS today",
    [timezone]
  );
  return rows[0].today;
}

export async function checkDueDateBounds(client, timezone, dueDate) {
  const { rows } = await client.query(
    `SELECT
       $2::date >= (now() AT TIME ZONE $1)::date AS not_past,
       $2::date <= ((now() AT TIME ZONE $1)::date + interval '5 years')::date AS within_five_years`,
    [timezone, dueDate]
  );
  return rows[0];
}

export async function patientExists(client, patientId) {
  const { rows } = await client.query('SELECT 1 FROM patients WHERE id = $1', [patientId]);
  return rows.length > 0;
}

export async function planBelongsToPatient(client, planId, patientId) {
  const { rows } = await client.query(
    'SELECT 1 FROM treatment_plans WHERE id = $1 AND patient_id = $2',
    [planId, patientId]
  );
  return rows.length > 0;
}

export async function visitBelongsToPatient(client, visitId, patientId) {
  const { rows } = await client.query(
    'SELECT 1 FROM visits WHERE id = $1 AND patient_id = $2',
    [visitId, patientId]
  );
  return rows.length > 0;
}

export async function insertFollowUp(
  client,
  { patientId, planId = null, sourceVisitId = null, kind, dueDate, note = null, createdBy }
) {
  const { rows } = await client.query(
    `INSERT INTO follow_ups (patient_id, plan_id, source_visit_id, kind, due_date, note, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, patient_id, plan_id, source_visit_id, kind, to_char(due_date, 'YYYY-MM-DD') AS due_date, status, note`,
    [patientId, planId, sourceVisitId, kind, dueDate, note, createdBy]
  );
  return rows[0];
}

export async function listFollowUpsByBucket(client, { timezone, bucket, days, limit }) {
  const params = [timezone];
  let bucketCondition;
  if (bucket === 'overdue') {
    bucketCondition = 'f.due_date < (now() AT TIME ZONE $1)::date';
  } else if (bucket === 'today') {
    bucketCondition = 'f.due_date = (now() AT TIME ZONE $1)::date';
  } else {
    params.push(days);
    bucketCondition = `f.due_date > (now() AT TIME ZONE $1)::date AND f.due_date <= ((now() AT TIME ZONE $1)::date + make_interval(days => $${params.length}))`;
  }

  params.push(limit + 1);

  const { rows } = await client.query(
    `SELECT f.id, f.kind, to_char(f.due_date, 'YYYY-MM-DD') AS due_date,
            GREATEST(0, ((now() AT TIME ZONE $1)::date - f.due_date))::int AS days_overdue,
            f.note,
            p.id AS patient_id, p.reg_no, p.full_name, p.phone_e164,
            tp.id AS plan_id, tp.title AS plan_title
     FROM follow_ups f
     JOIN patients p ON p.id = f.patient_id AND p.clinic_id = f.clinic_id
     LEFT JOIN treatment_plans tp ON tp.id = f.plan_id AND tp.clinic_id = f.clinic_id
     WHERE f.status = 'PENDING' AND ${bucketCondition}
     ORDER BY f.due_date ASC, p.full_name ASC, f.id ASC
     LIMIT $${params.length}`,
    params
  );
  return rows;
}

export async function findFollowUpById(client, followUpId) {
  const { rows } = await client.query(
    'SELECT id, patient_id, status FROM follow_ups WHERE id = $1',
    [followUpId]
  );
  return rows[0] || null;
}

const COLUMN_MAP = {
  dueDate: 'due_date',
  status: 'status',
  note: 'note',
};

export async function updateFollowUpById(client, followUpId, fields) {
  const setClauses = [];
  const values = [];

  for (const [key, val] of Object.entries(fields)) {
    const col = COLUMN_MAP[key];
    if (!col) continue;
    values.push(val);
    setClauses.push(`${col} = $${values.length}`);
  }

  if (setClauses.length === 0) return null;

  values.push(followUpId);
  const { rows } = await client.query(
    `UPDATE follow_ups
     SET ${setClauses.join(', ')}
     WHERE id = $${values.length}
     RETURNING id, patient_id, plan_id, source_visit_id, kind, to_char(due_date, 'YYYY-MM-DD') AS due_date, status, note`,
    values
  );
  return rows[0] || null;
}
