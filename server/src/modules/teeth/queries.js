export async function patientExists(client, patientId) {
  const { rows } = await client.query('SELECT 1 FROM patients WHERE id = $1', [patientId]);
  return rows.length > 0;
}

export async function visitBelongsToPatient(client, visitId, patientId) {
  const { rows } = await client.query(
    'SELECT 1 FROM visits WHERE id = $1 AND patient_id = $2',
    [visitId, patientId]
  );
  return rows.length > 0;
}

export async function findCurrentTeeth(client, patientId) {
  const { rows } = await client.query(
    `SELECT tooth, status, visit_id, note, recorded_by, recorded_at
     FROM v_current_teeth
     WHERE patient_id = $1`,
    [patientId]
  );
  return rows;
}

export async function findToothEvents(client, patientId, tooth) {
  const { rows } = await client.query(
    `SELECT id, patient_id, tooth, status, visit_id, note, recorded_by, recorded_at
     FROM tooth_events
     WHERE patient_id = $1 AND tooth = $2
     ORDER BY id DESC`,
    [patientId, tooth]
  );
  return rows;
}

export async function findVisitsByTooth(client, patientId, tooth) {
  const { rows } = await client.query(
    `SELECT v.id, v.visited_at, v.plan_id, tp.title AS plan_title,
            n.version AS note_version, n.clinical_notes, n.prescription, n.post_op, n.created_at AS note_created_at
     FROM visits v
     JOIN visit_teeth vt ON vt.visit_id = v.id AND vt.clinic_id = v.clinic_id
     LEFT JOIN treatment_plans tp ON tp.id = v.plan_id AND tp.clinic_id = v.clinic_id
     LEFT JOIN LATERAL (
       SELECT version, clinical_notes, prescription, post_op, created_at
       FROM visit_notes vn
       WHERE vn.visit_id = v.id
       ORDER BY version DESC
       LIMIT 1
     ) n ON true
     WHERE v.patient_id = $1 AND vt.tooth = $2
     ORDER BY v.visited_at DESC, v.id DESC`,
    [patientId, tooth]
  );
  return rows;
}

export async function findActiveMediaByTooth(client, patientId, tooth) {
  const { rows } = await client.query(
    `SELECT m.id, m.visit_id, m.kind, m.phase, m.mime_type, m.size_bytes,
            m.shared_with_patient, m.uploaded_by, m.created_at, m.activated_at
     FROM media m
     JOIN media_teeth mt ON mt.media_id = m.id AND mt.clinic_id = m.clinic_id
     WHERE m.patient_id = $1 AND mt.tooth = $2 AND m.status = 'ACTIVE'
     ORDER BY m.created_at DESC`,
    [patientId, tooth]
  );
  return rows;
}

export async function insertToothEvent(
  client,
  { patientId, tooth, status, visitId = null, note = null, recordedBy }
) {
  const { rows } = await client.query(
    `INSERT INTO tooth_events (patient_id, tooth, status, visit_id, note, recorded_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, patient_id, tooth, status, visit_id, note, recorded_by, recorded_at`,
    [patientId, tooth, status, visitId, note, recordedBy]
  );
  return rows[0];
}
