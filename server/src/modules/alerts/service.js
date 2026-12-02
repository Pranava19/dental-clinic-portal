import { withTenant } from '../../db/withTenant.js';
import { badRequest, notFound } from '../../utils/errors.js';
import { writeAudit } from '../audit/queries.js';
import * as queries from './queries.js';
import { DETAIL_REQUIRED_TYPES } from './schema.js';

function toAlertDto(row) {
  return {
    id: row.id,
    patientId: row.patient_id,
    type: row.type,
    detail: row.detail ?? null,
    severity: row.severity,
    isActive: row.is_active,
    createdAt: row.created_at,
  };
}

export async function createAlert(ctx, { actorId, patientId, input, ip }) {
  return withTenant(ctx, async (client) => {
    const exists = await queries.patientExists(client, patientId);
    if (!exists) {
      throw notFound('Patient not found');
    }

    const detail = input.detail && input.detail.length > 0 ? input.detail : null;
    const alert = await queries.insertAlert(client, {
      patientId,
      type: input.type,
      detail,
      severity: input.severity,
      createdBy: actorId,
    });

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId,
      action: 'ALERT_CREATE',
      metadata: { type: input.type },
      ip,
    });

    return { alert: toAlertDto(alert) };
  });
}

export async function updateAlert(ctx, { actorId, alertId, fields, ip }) {
  return withTenant(ctx, async (client) => {
    const existing = await queries.findAlertById(client, alertId);
    if (!existing) {
      throw notFound('Alert not found');
    }

    const nextFields = { ...fields };
    if (nextFields.detail !== undefined) {
      const normalizedDetail =
        nextFields.detail === null || nextFields.detail.length === 0 ? null : nextFields.detail;
      if (DETAIL_REQUIRED_TYPES.has(existing.type) && normalizedDetail === null) {
        throw badRequest('Detail is required for DRUG_ALLERGY and CUSTOM alerts');
      }
      nextFields.detail = normalizedDetail;
    }

    const updated = await queries.updateAlertById(client, alertId, nextFields);
    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId: updated.patient_id,
      action: 'ALERT_UPDATE',
      metadata: { fields: Object.keys(fields) },
      ip,
    });

    return { alert: toAlertDto(updated) };
  });
}
