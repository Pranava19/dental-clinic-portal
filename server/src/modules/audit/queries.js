export async function writeAudit(
  client,
  { actorId = null, actorRole = null, patientId = null, action, metadata = {}, ip = null }
) {
  await client.query(
    `INSERT INTO audit_logs (actor_id, actor_role, patient_id, action, metadata, ip)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::inet)`,
    [actorId, actorRole, patientId, action, JSON.stringify(metadata), ip || null]
  );
}
