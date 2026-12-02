export async function patientExists(client, patientId) {
  const { rows } = await client.query('SELECT 1 FROM patients WHERE id = $1', [patientId]);
  return rows.length > 0;
}

export async function insertAlert(
  client,
  { patientId, type, detail = null, severity, createdBy }
) {
  const { rows } = await client.query(
    `INSERT INTO medical_alerts (patient_id, type, detail, severity, created_by)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, patient_id, type, detail, severity, is_active, created_at`,
    [patientId, type, detail, severity, createdBy]
  );
  return rows[0];
}

export async function findAlertById(client, alertId) {
  const { rows } = await client.query(
    'SELECT id, patient_id, type FROM medical_alerts WHERE id = $1',
    [alertId]
  );
  return rows[0] || null;
}

const COLUMN_MAP = {
  detail: 'detail',
  severity: 'severity',
  isActive: 'is_active',
};

export async function updateAlertById(client, alertId, fields) {
  const setClauses = [];
  const values = [];

  for (const [key, val] of Object.entries(fields)) {
    const col = COLUMN_MAP[key];
    if (!col) continue;
    values.push(val);
    setClauses.push(`${col} = $${values.length}`);
  }

  if (setClauses.length === 0) {
    return null;
  }

  values.push(alertId);
  const { rows } = await client.query(
    `UPDATE medical_alerts
     SET ${setClauses.join(', ')}
     WHERE id = $${values.length}
     RETURNING id, patient_id, type, detail, severity, is_active, created_at`,
    values
  );
  return rows[0] || null;
}
