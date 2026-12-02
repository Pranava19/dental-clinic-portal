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

export async function stepBelongsToPlan(client, stepId, planId) {
  const { rows } = await client.query(
    'SELECT 1 FROM plan_steps WHERE id = $1 AND plan_id = $2',
    [stepId, planId]
  );
  return rows.length > 0;
}

export async function insertVisit(
  client,
  { patientId, planId = null, stepId = null, visitedAt = null, createdBy }
) {
  if (visitedAt) {
    const { rows } = await client.query(
      `INSERT INTO visits (patient_id, plan_id, step_id, visited_at, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, patient_id, plan_id, step_id, visited_at`,
      [patientId, planId, stepId, visitedAt, createdBy]
    );
    return rows[0];
  }

  const { rows } = await client.query(
    `INSERT INTO visits (patient_id, plan_id, step_id, created_by)
     VALUES ($1, $2, $3, $4)
     RETURNING id, patient_id, plan_id, step_id, visited_at`,
    [patientId, planId, stepId, createdBy]
  );
  return rows[0];
}

export async function insertVisitTeeth(client, { patientId, visitId, teeth }) {
  if (teeth.length === 0) return;
  await client.query(
    `INSERT INTO visit_teeth (patient_id, visit_id, tooth)
     SELECT $1, $2, unnest($3::smallint[])`,
    [patientId, visitId, teeth]
  );
}

export async function listVisits(client, { patientId, tooth, before, limit }) {
  const params = [patientId];
  const conditions = ['v.patient_id = $1'];

  if (tooth !== undefined) {
    params.push(tooth);
    conditions.push(
      `EXISTS (SELECT 1 FROM visit_teeth vt WHERE vt.visit_id = v.id AND vt.tooth = $${params.length})`
    );
  }

  if (before !== undefined) {
    params.push(before);
    conditions.push(`v.visited_at < $${params.length}`);
  }

  params.push(limit + 1);

  const { rows } = await client.query(
    `SELECT v.id, v.patient_id, v.visited_at,
            v.plan_id, tp.title AS plan_title,
            v.step_id, ps.seq AS step_seq, ps.title AS step_title
     FROM visits v
     LEFT JOIN treatment_plans tp ON tp.id = v.plan_id AND tp.clinic_id = v.clinic_id
     LEFT JOIN plan_steps ps ON ps.id = v.step_id AND ps.clinic_id = v.clinic_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY v.visited_at DESC, v.id DESC
     LIMIT $${params.length}`,
    params
  );
  return rows;
}

export async function findTeethByVisitIds(client, visitIds) {
  if (visitIds.length === 0) return [];
  const { rows } = await client.query(
    `SELECT visit_id, tooth
     FROM visit_teeth
     WHERE visit_id = ANY($1::uuid[])
     ORDER BY tooth ASC`,
    [visitIds]
  );
  return rows;
}

export async function findLatestNotesByVisitIds(client, visitIds) {
  if (visitIds.length === 0) return [];
  const { rows } = await client.query(
    `SELECT DISTINCT ON (visit_id)
            visit_id, version, clinical_notes, prescription, post_op, authored_by, created_at
     FROM visit_notes
     WHERE visit_id = ANY($1::uuid[])
     ORDER BY visit_id, version DESC`,
    [visitIds]
  );
  return rows;
}

export async function lockVisitForUpdate(client, visitId) {
  const { rows } = await client.query(
    'SELECT id, patient_id FROM visits WHERE id = $1 FOR UPDATE',
    [visitId]
  );
  return rows[0] || null;
}

export async function getMaxNoteVersion(client, visitId) {
  const { rows } = await client.query(
    'SELECT COALESCE(MAX(version), 0)::int AS max_ver FROM visit_notes WHERE visit_id = $1',
    [visitId]
  );
  return rows[0].max_ver;
}

export async function insertVisitNote(
  client,
  { visitId, version, patientId, clinicalNotes = null, prescription = null, postOp = null, authoredBy }
) {
  const { rows } = await client.query(
    `INSERT INTO visit_notes (visit_id, version, patient_id, clinical_notes, prescription, post_op, authored_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING visit_id, version, clinical_notes, prescription, post_op, authored_by, created_at`,
    [visitId, version, patientId, clinicalNotes, prescription, postOp, authoredBy]
  );
  return rows[0];
}
