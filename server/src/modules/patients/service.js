import { withTenant } from '../../db/withTenant.js';
import { notFound } from '../../utils/errors.js';
import { writeAudit } from '../audit/queries.js';
import * as queries from './queries.js';

function formatDob(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
}

function toPatientDto(row, { includeUpdatedAt = false } = {}) {
  const dto = {
    id: row.id,
    regNo: row.reg_no,
    fullName: row.full_name,
    dob: formatDob(row.dob),
    sex: row.sex ?? null,
    phone: row.phone_e164,
    address: row.address ?? null,
    createdAt: row.created_at,
  };
  if (includeUpdatedAt) {
    dto.updatedAt = row.updated_at;
  }
  return dto;
}

function toSearchItemDto(row) {
  return {
    id: row.id,
    regNo: row.reg_no,
    fullName: row.full_name,
    phone: row.phone_e164,
    dob: formatDob(row.dob),
    sex: row.sex ?? null,
  };
}

function toAlertSummaryDto(row) {
  return {
    id: row.id,
    type: row.type,
    detail: row.detail ?? null,
    severity: row.severity,
    createdAt: row.created_at,
  };
}

export async function createPatient(ctx, { actorId, input, ip }) {
  return withTenant(ctx, async (client) => {
    const patient = await queries.insertPatient(client, {
      fullName: input.fullName,
      dob: input.dob ?? null,
      sex: input.sex ?? null,
      phoneE164: input.phone,
      address: input.address ?? null,
      createdBy: actorId,
    });

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId: patient.id,
      action: 'PATIENT_CREATE',
      ip,
    });

    return { patient: toPatientDto(patient) };
  });
}

export async function searchPatients(ctx, { actorId, by, value, ip }) {
  return withTenant(ctx, async (client) => {
    let rows;
    if (by === 'regNo') {
      rows = await queries.findPatientsByRegNo(client, value);
    } else if (by === 'phone') {
      rows = await queries.findPatientsByPhone(client, value);
    } else {
      rows = await queries.findPatientsByName(client, value);
    }

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId: null,
      action: 'PATIENT_SEARCH',
      metadata: { by, resultCount: rows.length },
      ip,
    });

    return { results: rows.map(toSearchItemDto) };
  });
}

export async function getPatientProfile(ctx, { actorId, patientId, ip }) {
  return withTenant(ctx, async (client) => {
    const patient = await queries.findPatientById(client, patientId);
    if (!patient) {
      throw notFound('Patient not found');
    }

    const alerts = await queries.findActiveAlertsByPatientId(client, patientId);

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId: patient.id,
      action: 'PATIENT_VIEW',
      ip,
    });

    return {
      patient: toPatientDto(patient, { includeUpdatedAt: true }),
      alerts: alerts.map(toAlertSummaryDto),
    };
  });
}

export async function updatePatient(ctx, { actorId, patientId, fields, ip }) {
  return withTenant(ctx, async (client) => {
    const updated = await queries.updatePatientById(client, patientId, fields);
    if (!updated) {
      throw notFound('Patient not found');
    }

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId: updated.id,
      action: 'PATIENT_UPDATE',
      metadata: { fields: Object.keys(fields) },
      ip,
    });

    return { patient: toPatientDto(updated, { includeUpdatedAt: true }) };
  });
}
