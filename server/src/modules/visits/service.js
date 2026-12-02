import { env } from '../../config/env.js';
import { withTenant } from '../../db/withTenant.js';
import { badRequest, notFound, unprocessable } from '../../utils/errors.js';
import { writeAudit } from '../audit/queries.js';
import * as followUpQueries from '../followups/queries.js';
import { toFollowUpDto } from '../followups/service.js';
import * as queries from './queries.js';

function toNoteDto(row) {
  return {
    visitId: row.visit_id,
    version: row.version,
    clinicalNotes: row.clinical_notes ?? null,
    prescription: row.prescription ?? null,
    postOp: row.post_op ?? null,
    authoredBy: row.authored_by,
    createdAt: row.created_at,
  };
}

export async function createVisit(ctx, { actorId, patientId, input, ip }) {
  return withTenant(ctx, async (client) => {
    const exists = await queries.patientExists(client, patientId);
    if (!exists) {
      throw notFound('Patient not found');
    }

    if (input.planId) {
      const okPlan = await queries.planBelongsToPatient(client, input.planId, patientId);
      if (!okPlan) {
        throw unprocessable('Treatment plan does not belong to this patient');
      }
      if (input.stepId) {
        const okStep = await queries.stepBelongsToPlan(client, input.stepId, input.planId);
        if (!okStep) {
          throw unprocessable('Plan step does not belong to this treatment plan');
        }
      }
    }

    const visit = await queries.insertVisit(client, {
      patientId,
      planId: input.planId ?? null,
      stepId: input.stepId ?? null,
      visitedAt: input.visitedAt ?? null,
      createdBy: actorId,
    });

    await queries.insertVisitTeeth(client, {
      patientId,
      visitId: visit.id,
      teeth: input.teeth,
    });

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId,
      action: 'VISIT_CREATE',
      metadata: { visitId: visit.id },
      ip,
    });

    let followUp = null;
    if (input.nextSittingDate) {
      const bounds = await followUpQueries.checkDueDateBounds(
        client,
        env.CLINIC_TIMEZONE,
        input.nextSittingDate
      );
      if (!bounds.not_past || !bounds.within_five_years) {
        throw badRequest('nextSittingDate must be between today and 5 years from today');
      }
      const fuRow = await followUpQueries.insertFollowUp(client, {
        patientId,
        planId: input.planId,
        sourceVisitId: visit.id,
        kind: 'SITTING',
        dueDate: input.nextSittingDate,
        note:
          input.nextSittingNote && input.nextSittingNote.length > 0 ? input.nextSittingNote : null,
        createdBy: actorId,
      });
      await writeAudit(client, {
        actorId,
        actorRole: ctx.role,
        patientId,
        action: 'FOLLOWUP_CREATE',
        metadata: { followUpId: fuRow.id, kind: 'SITTING' },
        ip,
      });
      followUp = toFollowUpDto(fuRow);
    }

    return {
      visit: {
        id: visit.id,
        patientId: visit.patient_id,
        visitedAt: visit.visited_at,
        planId: visit.plan_id ?? null,
        stepId: visit.step_id ?? null,
        teeth: [...input.teeth].sort((a, b) => a - b),
      },
      followUp,
    };
  });
}

export async function listVisits(ctx, { actorId, patientId, tooth, limit, before, ip }) {
  return withTenant(ctx, async (client) => {
    const exists = await queries.patientExists(client, patientId);
    if (!exists) {
      throw notFound('Patient not found');
    }

    const rows = await queries.listVisits(client, { patientId, tooth, before, limit });
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const visitIds = pageRows.map((r) => r.id);

    const [teethRows, noteRows] = await Promise.all([
      queries.findTeethByVisitIds(client, visitIds),
      queries.findLatestNotesByVisitIds(client, visitIds),
    ]);

    const teethByVisit = new Map();
    for (const t of teethRows) {
      if (!teethByVisit.has(t.visit_id)) teethByVisit.set(t.visit_id, []);
      teethByVisit.get(t.visit_id).push(t.tooth);
    }

    const noteByVisit = new Map();
    for (const n of noteRows) {
      noteByVisit.set(n.visit_id, {
        version: n.version,
        clinicalNotes: n.clinical_notes ?? null,
        prescription: n.prescription ?? null,
        postOp: n.post_op ?? null,
        authoredBy: n.authored_by,
        createdAt: n.created_at,
      });
    }

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId,
      action: 'VISITS_VIEW',
      metadata: { resultCount: pageRows.length, toothFiltered: tooth !== undefined },
      ip,
    });

    const visits = pageRows.map((v) => ({
      id: v.id,
      patientId: v.patient_id,
      visitedAt: v.visited_at,
      plan: v.plan_id ? { id: v.plan_id, title: v.plan_title } : null,
      step: v.step_id ? { id: v.step_id, seq: v.step_seq, title: v.step_title } : null,
      teeth: teethByVisit.get(v.id) || [],
      note: noteByVisit.get(v.id) || null,
    }));

    const nextBefore = hasMore && pageRows.length > 0 ? pageRows[pageRows.length - 1].visited_at : null;

    return { visits, nextBefore };
  });
}

export async function createNote(ctx, { actorId, visitId, input, ip }) {
  return withTenant(ctx, async (client) => {
    const locked = await queries.lockVisitForUpdate(client, visitId);
    if (!locked) {
      throw notFound('Visit not found');
    }

    const maxVer = await queries.getMaxNoteVersion(client, visitId);
    const version = maxVer + 1;

    const note = await queries.insertVisitNote(client, {
      visitId,
      version,
      patientId: locked.patient_id,
      clinicalNotes: input.clinicalNotes && input.clinicalNotes.length > 0 ? input.clinicalNotes : null,
      prescription: input.prescription && input.prescription.length > 0 ? input.prescription : null,
      postOp: input.postOp && input.postOp.length > 0 ? input.postOp : null,
      authoredBy: actorId,
    });

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId: locked.patient_id,
      action: 'NOTE_CREATE',
      metadata: { visitId, version },
      ip,
    });

    return { note: toNoteDto(note) };
  });
}
