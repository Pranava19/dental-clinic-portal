import { env } from '../../config/env.js';
import { withTenant } from '../../db/withTenant.js';
import { badRequest, notFound, unprocessable } from '../../utils/errors.js';
import { writeAudit } from '../audit/queries.js';
import * as queries from './queries.js';

export function toFollowUpDto(row) {
  return {
    id: row.id,
    patientId: row.patient_id,
    planId: row.plan_id ?? null,
    sourceVisitId: row.source_visit_id ?? null,
    kind: row.kind,
    dueDate: row.due_date,
    status: row.status,
    note: row.note ?? null,
  };
}

export async function listFollowUps(ctx, { actorId, bucket, days, limit, ip }) {
  return withTenant(ctx, async (client) => {
    const [today, rows] = await Promise.all([
      queries.getClinicToday(client, env.CLINIC_TIMEZONE),
      queries.listFollowUpsByBucket(client, {
        timezone: env.CLINIC_TIMEZONE,
        bucket,
        days,
        limit,
      }),
    ]);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId: null,
      action: 'FOLLOWUPS_VIEW',
      metadata: { bucket, resultCount: pageRows.length },
      ip,
    });

    return {
      bucket,
      today,
      hasMore,
      items: pageRows.map((r) => ({
        id: r.id,
        kind: r.kind,
        dueDate: r.due_date,
        daysOverdue: bucket === 'overdue' ? r.days_overdue : 0,
        note: r.note ?? null,
        patient: {
          id: r.patient_id,
          regNo: r.reg_no,
          fullName: r.full_name,
          phone: r.phone_e164,
        },
        plan: r.plan_id ? { id: r.plan_id, title: r.plan_title } : null,
      })),
    };
  });
}

export async function createFollowUp(ctx, { actorId, patientId, input, ip }) {
  return withTenant(ctx, async (client) => {
    const exists = await queries.patientExists(client, patientId);
    if (!exists) {
      throw notFound('Patient not found');
    }

    const bounds = await queries.checkDueDateBounds(client, env.CLINIC_TIMEZONE, input.dueDate);
    if (!bounds.not_past || !bounds.within_five_years) {
      throw badRequest('dueDate must be between today and 5 years from today');
    }

    if (input.planId) {
      const okPlan = await queries.planBelongsToPatient(client, input.planId, patientId);
      if (!okPlan) {
        throw unprocessable('Treatment plan does not belong to this patient');
      }
    }

    if (input.sourceVisitId) {
      const okVisit = await queries.visitBelongsToPatient(client, input.sourceVisitId, patientId);
      if (!okVisit) {
        throw unprocessable('Source visit does not belong to this patient');
      }
    }

    const followUp = await queries.insertFollowUp(client, {
      patientId,
      planId: input.planId ?? null,
      sourceVisitId: input.sourceVisitId ?? null,
      kind: input.kind,
      dueDate: input.dueDate,
      note: input.note && input.note.length > 0 ? input.note : null,
      createdBy: actorId,
    });

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId,
      action: 'FOLLOWUP_CREATE',
      metadata: { followUpId: followUp.id, kind: followUp.kind },
      ip,
    });

    return { followUp: toFollowUpDto(followUp) };
  });
}

export async function updateFollowUp(ctx, { actorId, followUpId, fields, ip }) {
  return withTenant(ctx, async (client) => {
    const existing = await queries.findFollowUpById(client, followUpId);
    if (!existing) {
      throw notFound('Follow-up not found');
    }
    if (existing.status !== 'PENDING') {
      throw unprocessable('Only PENDING follow-ups can be updated');
    }

    const nextFields = { ...fields };
    if (nextFields.dueDate !== undefined) {
      const bounds = await queries.checkDueDateBounds(client, env.CLINIC_TIMEZONE, nextFields.dueDate);
      if (!bounds.not_past || !bounds.within_five_years) {
        throw badRequest('dueDate must be between today and 5 years from today');
      }
    }
    if (nextFields.note !== undefined) {
      nextFields.note =
        nextFields.note === null || nextFields.note.length === 0 ? null : nextFields.note;
    }

    const updated = await queries.updateFollowUpById(client, followUpId, nextFields);

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId: updated.patient_id,
      action: 'FOLLOWUP_UPDATE',
      metadata: { followUpId: updated.id, fields: Object.keys(fields) },
      ip,
    });

    return { followUp: toFollowUpDto(updated) };
  });
}
