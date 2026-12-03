import { withTenant } from '../../db/withTenant.js';
import { notFound, unprocessable } from '../../utils/errors.js';
import { parsePaise } from '../../utils/money.js';
import { writeAudit } from '../audit/queries.js';
import * as queries from './queries.js';
import { ALL_FDI_TEETH } from './schema.js';

function toEventDto(row) {
  return {
    id: Number(row.id),
    patientId: row.patient_id,
    tooth: row.tooth,
    status: row.status,
    visitId: row.visit_id ?? null,
    note: row.note ?? null,
    recordedBy: row.recorded_by,
    recordedAt: row.recorded_at,
  };
}

export async function getTeeth(ctx, { actorId, patientId, ip }) {
  return withTenant(ctx, async (client) => {
    const exists = await queries.patientExists(client, patientId);
    if (!exists) {
      throw notFound('Patient not found');
    }

    const rows = await queries.findCurrentTeeth(client, patientId);
    const byTooth = new Map(rows.map((r) => [r.tooth, r]));

    const teeth = ALL_FDI_TEETH.map((tooth) => {
      const r = byTooth.get(tooth);
      if (!r) {
        return {
          tooth,
          status: 'HEALTHY',
          visitId: null,
          note: null,
          recordedBy: null,
          recordedAt: null,
        };
      }
      return {
        tooth,
        status: r.status,
        visitId: r.visit_id ?? null,
        note: r.note ?? null,
        recordedBy: r.recorded_by,
        recordedAt: r.recorded_at,
      };
    });

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId,
      action: 'TEETH_VIEW',
      ip,
    });

    return { teeth };
  });
}

export async function getToothHistory(ctx, { actorId, patientId, tooth, ip }) {
  return withTenant(ctx, async (client) => {
    const exists = await queries.patientExists(client, patientId);
    if (!exists) {
      throw notFound('Patient not found');
    }

    const [eventRows, visitRows, mediaRows] = await Promise.all([
      queries.findToothEvents(client, patientId, tooth),
      queries.findVisitsByTooth(client, patientId, tooth),
      queries.findActiveMediaByTooth(client, patientId, tooth),
    ]);

    const currentStatus = eventRows.length > 0 ? eventRows[0].status : 'HEALTHY';

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId,
      action: 'TOOTH_HISTORY_VIEW',
      metadata: { tooth },
      ip,
    });

    return {
      tooth,
      currentStatus,
      events: eventRows.map(toEventDto),
      visits: visitRows.map((v) => ({
        id: v.id,
        visitedAt: v.visited_at,
        plan: v.plan_id ? { id: v.plan_id, title: v.plan_title } : null,
        note: v.note_version
          ? {
              version: v.note_version,
              clinicalNotes: v.clinical_notes ?? null,
              prescription: v.prescription ?? null,
              postOp: v.post_op ?? null,
              createdAt: v.note_created_at,
            }
          : null,
      })),
      media: mediaRows.map((m) => ({
        id: m.id,
        visitId: m.visit_id ?? null,
        kind: m.kind,
        phase: m.phase,
        mimeType: m.mime_type,
        sizeBytes: parsePaise(m.size_bytes),
        sharedWithPatient: m.shared_with_patient,
        uploadedBy: m.uploaded_by,
        createdAt: m.created_at,
        activatedAt: m.activated_at,
      })),
    };
  });
}

export async function recordToothEvent(ctx, { actorId, patientId, tooth, input, ip }) {
  return withTenant(ctx, async (client) => {
    const exists = await queries.patientExists(client, patientId);
    if (!exists) {
      throw notFound('Patient not found');
    }

    if (input.visitId) {
      const okVisit = await queries.visitBelongsToPatient(client, input.visitId, patientId);
      if (!okVisit) {
        throw unprocessable('Visit does not belong to this patient');
      }
    }

    const row = await queries.insertToothEvent(client, {
      patientId,
      tooth,
      status: input.status,
      visitId: input.visitId ?? null,
      note: input.note && input.note.length > 0 ? input.note : null,
      recordedBy: actorId,
    });

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId,
      action: 'TOOTH_EVENT_CREATE',
      metadata: { tooth, status: input.status },
      ip,
    });

    return { event: toEventDto(row) };
  });
}
