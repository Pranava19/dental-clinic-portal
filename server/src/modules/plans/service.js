import { withTenant } from '../../db/withTenant.js';
import { notFound, unprocessable } from '../../utils/errors.js';
import { parsePaise } from '../../utils/money.js';
import { writeAudit } from '../audit/queries.js';
import * as queries from './queries.js';

const MAX_STEPS_PER_PLAN = 30;

function toStepDto(row, { includePlanId = false } = {}) {
  const dto = {
    id: row.id,
    seq: row.seq,
    title: row.title,
    status: row.status,
  };
  if (includePlanId) {
    dto.planId = row.plan_id;
  }
  return dto;
}

function toPlanDto(row, steps) {
  return {
    id: row.id,
    patientId: row.patient_id,
    title: row.title,
    diagnosis: row.diagnosis ?? null,
    status: row.status,
    estimatePaise: parsePaise(row.estimate_paise),
    paidPaise: parsePaise(row.paid_paise ?? 0),
    balancePaise: parsePaise(row.balance_paise ?? row.estimate_paise),
    createdAt: row.created_at,
    steps: steps.map((s) => toStepDto(s)),
  };
}

export async function listPlans(ctx, { actorId, patientId, ip }) {
  return withTenant(ctx, async (client) => {
    const exists = await queries.patientExists(client, patientId);
    if (!exists) {
      throw notFound('Patient not found');
    }

    const plans = await queries.findPlansWithBalancesByPatient(client, patientId);
    const stepRows = await queries.findStepsByPlanIds(
      client,
      plans.map((p) => p.id)
    );

    const stepsByPlan = new Map();
    for (const s of stepRows) {
      if (!stepsByPlan.has(s.plan_id)) stepsByPlan.set(s.plan_id, []);
      stepsByPlan.get(s.plan_id).push(s);
    }

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId,
      action: 'PLANS_VIEW',
      metadata: { resultCount: plans.length },
      ip,
    });

    return {
      plans: plans.map((p) => toPlanDto(p, stepsByPlan.get(p.id) || [])),
    };
  });
}

export async function createPlan(ctx, { actorId, patientId, input, ip }) {
  return withTenant(ctx, async (client) => {
    const exists = await queries.patientExists(client, patientId);
    if (!exists) {
      throw notFound('Patient not found');
    }

    const plan = await queries.insertPlan(client, {
      patientId,
      title: input.title,
      diagnosis: input.diagnosis && input.diagnosis.length > 0 ? input.diagnosis : null,
      estimatePaise: input.estimatePaise,
      createdBy: actorId,
    });

    const steps = [];
    for (let i = 0; i < input.steps.length; i += 1) {
      const step = await queries.insertPlanStep(client, {
        planId: plan.id,
        seq: i + 1,
        title: input.steps[i].title,
      });
      steps.push(step);
    }

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId,
      action: 'PLAN_CREATE',
      metadata: { planId: plan.id, stepCount: steps.length },
      ip,
    });

    return { plan: toPlanDto(plan, steps) };
  });
}

export async function updatePlan(ctx, { actorId, planId, fields, ip }) {
  return withTenant(ctx, async (client) => {
    const nextFields = { ...fields };
    if (nextFields.diagnosis !== undefined) {
      nextFields.diagnosis =
        nextFields.diagnosis === null || nextFields.diagnosis.length === 0
          ? null
          : nextFields.diagnosis;
    }

    const updated = await queries.updatePlanById(client, planId, nextFields);
    if (!updated) {
      throw notFound('Treatment plan not found');
    }

    const plan = await queries.findPlanWithBalanceById(client, planId);
    const steps = await queries.findStepsByPlanIds(client, [planId]);

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId: updated.patient_id,
      action: 'PLAN_UPDATE',
      metadata: { planId, fields: Object.keys(fields) },
      ip,
    });

    return { plan: toPlanDto(plan, steps) };
  });
}

export async function addStep(ctx, { actorId, planId, title, ip }) {
  return withTenant(ctx, async (client) => {
    const locked = await queries.lockPlanForUpdate(client, planId);
    if (!locked) {
      throw notFound('Treatment plan not found');
    }

    const stats = await queries.getPlanStepStats(client, planId);
    if (stats.cnt >= MAX_STEPS_PER_PLAN) {
      throw unprocessable(`Maximum ${MAX_STEPS_PER_PLAN} steps allowed per plan`);
    }

    const seq = stats.max_seq + 1;
    const step = await queries.insertPlanStep(client, { planId, seq, title });

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId: locked.patient_id,
      action: 'PLAN_STEP_ADD',
      metadata: { planId, seq },
      ip,
    });

    return { step: toStepDto(step, { includePlanId: true }) };
  });
}

export async function updateStep(ctx, { actorId, stepId, fields, ip }) {
  return withTenant(ctx, async (client) => {
    const step = await queries.updateStepById(client, stepId, fields);
    if (!step) {
      throw notFound('Plan step not found');
    }

    const patientId = await queries.findPlanPatientId(client, step.plan_id);

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId,
      action: 'PLAN_STEP_UPDATE',
      metadata: { stepId: step.id, fields: Object.keys(fields) },
      ip,
    });

    return { step: toStepDto(step, { includePlanId: true }) };
  });
}
