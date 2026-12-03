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

export async function listAuditLogs(client, { patientId, action, from, to, beforeId, limit }) {
  const conditions = [];
  const params = [];

  if (patientId) {
    params.push(patientId);
    conditions.push(`a.patient_id = $${params.length}`);
  }
  if (action) {
    params.push(action);
    conditions.push(`a.action = $${params.length}`);
  }
  if (from) {
    params.push(from);
    conditions.push(`a.created_at >= $${params.length}::timestamptz`);
  }
  if (to) {
    params.push(to);
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      conditions.push(`a.created_at < ($${params.length}::date + INTERVAL '1 day')`);
    } else {
      conditions.push(`a.created_at <= $${params.length}::timestamptz`);
    }
  }
  if (beforeId) {
    params.push(beforeId);
    conditions.push(`a.id < $${params.length}::bigint`);
  }

  params.push(limit + 1);
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const { rows } = await client.query(
    `SELECT a.id::text AS id,
            a.actor_id,
            u.full_name AS actor_name,
            u.email AS actor_email,
            a.actor_role,
            a.patient_id,
            p.reg_no AS patient_reg_no,
            p.full_name AS patient_name,
            a.action,
            a.metadata,
            host(a.ip) AS ip,
            a.created_at
     FROM audit_logs a
     LEFT JOIN users u ON u.clinic_id = a.clinic_id AND u.id = a.actor_id
     LEFT JOIN patients p ON p.clinic_id = a.clinic_id AND p.id = a.patient_id
     ${whereClause}
     ORDER BY a.id DESC
     LIMIT $${params.length}`,
    params
  );

  return rows;
}
