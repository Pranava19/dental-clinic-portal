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

export async function insertPendingMedia(
  client,
  { id, patientId, visitId = null, kind, phase, objectKey, mimeType, sizeBytes, uploadedBy }
) {
  const { rows } = await client.query(
    `INSERT INTO media (id, patient_id, visit_id, kind, phase, object_key, mime_type, size_bytes, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, patient_id, visit_id, kind, phase, object_key, mime_type, size_bytes, status,
               shared_with_patient, uploaded_by, created_at, activated_at`,
    [id, patientId, visitId, kind, phase, objectKey, mimeType, sizeBytes, uploadedBy]
  );
  return rows[0];
}

export async function insertMediaTeeth(client, { patientId, mediaId, teeth }) {
  if (teeth.length === 0) return;
  await client.query(
    `INSERT INTO media_teeth (patient_id, media_id, tooth)
     SELECT $1, $2, unnest($3::smallint[])`,
    [patientId, mediaId, teeth]
  );
}

export async function replaceMediaTeeth(client, { patientId, mediaId, teeth }) {
  await client.query('DELETE FROM media_teeth WHERE media_id = $1', [mediaId]);
  await insertMediaTeeth(client, { patientId, mediaId, teeth });
}

export async function findMediaById(client, mediaId) {
  const { rows } = await client.query(
    `SELECT id, clinic_id, patient_id, visit_id, kind, phase, object_key, mime_type, size_bytes,
            status, shared_with_patient, uploaded_by, created_at, activated_at, deleted_at
     FROM media
     WHERE id = $1`,
    [mediaId]
  );
  return rows[0] || null;
}

export async function findTeethByMediaIds(client, mediaIds) {
  if (mediaIds.length === 0) return [];
  const { rows } = await client.query(
    `SELECT media_id, tooth
     FROM media_teeth
     WHERE media_id = ANY($1::uuid[])
     ORDER BY tooth ASC`,
    [mediaIds]
  );
  return rows;
}

export async function markMediaActive(client, mediaId) {
  const { rows } = await client.query(
    `UPDATE media
     SET status = 'ACTIVE', activated_at = now()
     WHERE id = $1
     RETURNING id, patient_id, visit_id, kind, phase, mime_type, size_bytes, status,
               shared_with_patient, uploaded_by, created_at, activated_at`,
    [mediaId]
  );
  return rows[0];
}

export async function markMediaRejected(client, mediaId) {
  await client.query("UPDATE media SET status = 'REJECTED' WHERE id = $1", [mediaId]);
}

export async function listActiveMedia(client, { patientId, tooth, kind, phase }) {
  const params = [patientId];
  const conditions = ["m.patient_id = $1", "m.status = 'ACTIVE'"];

  if (tooth !== undefined) {
    params.push(tooth);
    conditions.push(
      `EXISTS (SELECT 1 FROM media_teeth mt WHERE mt.media_id = m.id AND mt.tooth = $${params.length})`
    );
  }
  if (kind !== undefined) {
    params.push(kind);
    conditions.push(`m.kind = $${params.length}`);
  }
  if (phase !== undefined) {
    params.push(phase);
    conditions.push(`m.phase = $${params.length}`);
  }

  const { rows } = await client.query(
    `SELECT m.id, m.patient_id, m.visit_id, m.kind, m.phase, m.mime_type, m.size_bytes,
            m.shared_with_patient, m.uploaded_by, m.created_at, m.activated_at
     FROM media m
     WHERE ${conditions.join(' AND ')}
     ORDER BY m.created_at DESC, m.id DESC`,
    params
  );
  return rows;
}

const COLUMN_MAP = {
  phase: 'phase',
  sharedWithPatient: 'shared_with_patient',
};

export async function updateMediaFields(client, mediaId, fields) {
  const setClauses = [];
  const values = [];

  for (const [key, val] of Object.entries(fields)) {
    const col = COLUMN_MAP[key];
    if (!col) continue;
    values.push(val);
    setClauses.push(`${col} = $${values.length}`);
  }

  if (setClauses.length === 0) {
    return findMediaById(client, mediaId);
  }

  values.push(mediaId);
  const { rows } = await client.query(
    `UPDATE media
     SET ${setClauses.join(', ')}
     WHERE id = $${values.length}
     RETURNING id, patient_id, visit_id, kind, phase, mime_type, size_bytes, status,
               shared_with_patient, uploaded_by, created_at, activated_at`,
    values
  );
  return rows[0] || null;
}

export async function softDeleteMedia(client, mediaId) {
  const { rows } = await client.query(
    `UPDATE media
     SET status = 'DELETED', deleted_at = now()
     WHERE id = $1 AND status <> 'DELETED'
     RETURNING id, patient_id, object_key`,
    [mediaId]
  );
  return rows[0] || null;
}
