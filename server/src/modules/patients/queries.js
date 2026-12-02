export async function insertPatient(
  client,
  { fullName, dob = null, sex = null, phoneE164, address = null, createdBy }
) {
  const { rows } = await client.query(
    `INSERT INTO patients (full_name, dob, sex, phone_e164, address, created_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, reg_no, full_name, to_char(dob, 'YYYY-MM-DD') AS dob, sex, phone_e164, address, created_at, updated_at`,
    [fullName, dob, sex, phoneE164, address, createdBy]
  );
  return rows[0];
}

export async function findPatientsByRegNo(client, regNo) {
  const { rows } = await client.query(
    `SELECT id, reg_no, full_name, phone_e164, to_char(dob, 'YYYY-MM-DD') AS dob, sex
     FROM patients
     WHERE reg_no = $1
     ORDER BY full_name ASC
     LIMIT 20`,
    [regNo]
  );
  return rows;
}

export async function findPatientsByPhone(client, phoneE164) {
  const { rows } = await client.query(
    `SELECT id, reg_no, full_name, phone_e164, to_char(dob, 'YYYY-MM-DD') AS dob, sex
     FROM patients
     WHERE phone_e164 = $1
     ORDER BY full_name ASC
     LIMIT 20`,
    [phoneE164]
  );
  return rows;
}

export async function findPatientsByName(client, name) {
  await client.query("SELECT set_config('pg_trgm.word_similarity_threshold', '0.4', true)");
  const { rows } = await client.query(
    `SELECT id, reg_no, full_name, phone_e164, to_char(dob, 'YYYY-MM-DD') AS dob, sex
     FROM search_patients_by_name($1)`,
    [name]
  );
  return rows;
}

export async function findPatientById(client, id) {
  const { rows } = await client.query(
    `SELECT id, reg_no, full_name, to_char(dob, 'YYYY-MM-DD') AS dob, sex, phone_e164, address, created_at, updated_at
     FROM patients
     WHERE id = $1`,
    [id]
  );
  return rows[0] || null;
}

export async function findActiveAlertsByPatientId(client, patientId) {
  const { rows } = await client.query(
    `SELECT id, type, detail, severity, created_at
     FROM medical_alerts
     WHERE patient_id = $1 AND is_active = true
     ORDER BY CASE severity WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END, created_at ASC`,
    [patientId]
  );
  return rows;
}

const COLUMN_MAP = {
  fullName: 'full_name',
  dob: 'dob',
  sex: 'sex',
  phone: 'phone_e164',
  address: 'address',
};

export async function updatePatientById(client, id, fields) {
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

  values.push(id);
  const { rows } = await client.query(
    `UPDATE patients
     SET ${setClauses.join(', ')}, updated_at = now()
     WHERE id = $${values.length}
     RETURNING id, reg_no, full_name, to_char(dob, 'YYYY-MM-DD') AS dob, sex, phone_e164, address, created_at, updated_at`,
    values
  );
  return rows[0] || null;
}
