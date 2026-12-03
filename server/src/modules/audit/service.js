import { withTenant } from '../../db/withTenant.js';
import * as queries from './queries.js';

export async function listAuditLogs(ctx, filters) {
  return withTenant(ctx, async (client) => {
    const rows = await queries.listAuditLogs(client, filters);
    const hasMore = rows.length > filters.limit;
    const slice = hasMore ? rows.slice(0, filters.limit) : rows;
    const nextBeforeId = hasMore ? slice[slice.length - 1].id : null;

    return {
      logs: slice.map((r) => ({
        id: r.id,
        actorId: r.actor_id ?? null,
        actorName: r.actor_name ?? null,
        actorEmail: r.actor_email ?? null,
        actorRole: r.actor_role ?? null,
        patientId: r.patient_id ?? null,
        patientRegNo: r.patient_reg_no ?? null,
        patientName: r.patient_name ?? null,
        action: r.action,
        metadata: r.metadata || {},
        ip: r.ip ?? null,
        createdAt: r.created_at,
      })),
      nextBeforeId,
    };
  });
}
