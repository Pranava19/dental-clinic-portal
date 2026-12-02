import crypto from 'node:crypto';
import { withTenant } from '../../db/withTenant.js';
import {
  alreadyReversed,
  idempotencyKeyReused,
  notFound,
  unprocessable,
} from '../../utils/errors.js';
import { parsePaise } from '../../utils/money.js';
import { writeAudit } from '../audit/queries.js';
import * as queries from './queries.js';

function toPaymentDto(row) {
  return {
    id: row.id,
    planId: row.plan_id,
    patientId: row.patient_id,
    visitId: row.visit_id ?? null,
    amountPaise: parsePaise(row.amount_paise),
    method: row.method,
    reversesId: row.reverses_id ?? null,
    receivedBy: row.received_by,
    paidAt: row.paid_at,
  };
}

function toBalanceDto(row) {
  return {
    estimatePaise: parsePaise(row.estimate_paise),
    paidPaise: parsePaise(row.paid_paise),
    balancePaise: parsePaise(row.balance_paise),
  };
}

function matchesIdempotentRequest(existing, { planId, amountPaise, method, visitId }) {
  return (
    existing.plan_id === planId &&
    parsePaise(existing.amount_paise) === amountPaise &&
    existing.method === method &&
    (existing.visit_id ?? null) === (visitId ?? null)
  );
}

export async function recordPayment(ctx, { actorId, planId, idempotencyKey, input, ip }) {
  const reqParams = {
    planId,
    amountPaise: input.amountPaise,
    method: input.method,
    visitId: input.visitId ?? null,
  };

  try {
    return await withTenant(ctx, async (client) => {
      const existing = await queries.findPaymentByIdempotencyKey(client, idempotencyKey);
      if (existing) {
        if (!matchesIdempotentRequest(existing, reqParams)) {
          throw idempotencyKeyReused();
        }
        const balance = await queries.findPlanBalance(client, existing.plan_id);
        return {
          replayed: true,
          payment: toPaymentDto(existing),
          balance: toBalanceDto(balance),
        };
      }

      const plan = await queries.findPlanForPayment(client, planId);
      if (!plan) {
        throw notFound('Treatment plan not found');
      }
      if (plan.status === 'CANCELLED') {
        throw unprocessable('Cannot record payment on a cancelled plan');
      }

      if (reqParams.visitId) {
        const okVisit = await queries.visitBelongsToPatient(client, reqParams.visitId, plan.patient_id);
        if (!okVisit) {
          throw unprocessable('Visit does not belong to this patient');
        }
      }

      const payment = await queries.insertPayment(client, {
        patientId: plan.patient_id,
        planId,
        visitId: reqParams.visitId,
        amountPaise: reqParams.amountPaise,
        method: reqParams.method,
        idempotencyKey,
        receivedBy: actorId,
      });

      const balance = await queries.findPlanBalance(client, planId);

      await writeAudit(client, {
        actorId,
        actorRole: ctx.role,
        patientId: plan.patient_id,
        action: 'PAYMENT_CREATE',
        metadata: {
          planId,
          paymentId: payment.id,
          amountPaise: reqParams.amountPaise,
          method: reqParams.method,
        },
        ip,
      });

      return {
        replayed: false,
        payment: toPaymentDto(payment),
        balance: toBalanceDto(balance),
      };
    });
  } catch (err) {
    if (err?.code === '23505' || err?.code === '23514') {
      const recheck = await withTenant(ctx, async (client) => {
        const existing = await queries.findPaymentByIdempotencyKey(client, idempotencyKey);
        if (!existing) return null;
        if (!matchesIdempotentRequest(existing, reqParams)) {
          throw idempotencyKeyReused();
        }
        const balance = await queries.findPlanBalance(client, existing.plan_id);
        return {
          replayed: true,
          payment: toPaymentDto(existing),
          balance: toBalanceDto(balance),
        };
      });
      if (recheck) {
        return recheck;
      }
    }
    throw err;
  }
}

export async function reversePayment(ctx, { actorId, paymentId, reasonCode, ip }) {
  try {
    return await withTenant(ctx, async (client) => {
      const original = await queries.findPaymentById(client, paymentId);
      if (!original) {
        throw notFound('Payment not found');
      }

      const origAmount = parsePaise(original.amount_paise);
      if (original.reverses_id !== null || origAmount < 0) {
        throw unprocessable('Cannot reverse a reversal');
      }

      const already = await queries.reversalExists(client, original.id);
      if (already) {
        throw alreadyReversed();
      }

      const reversal = await queries.insertReversal(client, {
        patientId: original.patient_id,
        planId: original.plan_id,
        visitId: original.visit_id ?? null,
        amountPaise: -origAmount,
        method: original.method,
        reversesId: original.id,
        idempotencyKey: crypto.randomUUID(),
        receivedBy: actorId,
      });

      const balance = await queries.findPlanBalance(client, original.plan_id);

      await writeAudit(client, {
        actorId,
        actorRole: ctx.role,
        patientId: original.patient_id,
        action: 'PAYMENT_REVERSAL',
        metadata: {
          paymentId: original.id,
          reversalId: reversal.id,
          reasonCode,
        },
        ip,
      });

      return {
        payment: toPaymentDto(reversal),
        balance: toBalanceDto(balance),
      };
    });
  } catch (err) {
    if (err?.code === '23505' || err?.code === '23514') {
      const exists = await withTenant(ctx, (client) => queries.reversalExists(client, paymentId));
      if (exists) {
        throw alreadyReversed();
      }
    }
    throw err;
  }
}

export async function listPlanPayments(ctx, { actorId, planId, ip }) {
  return withTenant(ctx, async (client) => {
    const plan = await queries.findPlanForPayment(client, planId);
    if (!plan) {
      throw notFound('Treatment plan not found');
    }

    const [balance, rows] = await Promise.all([
      queries.findPlanBalance(client, planId),
      queries.listPaymentsByPlan(client, planId),
    ]);

    await writeAudit(client, {
      actorId,
      actorRole: ctx.role,
      patientId: plan.patient_id,
      action: 'PAYMENTS_VIEW',
      metadata: { planId, resultCount: rows.length },
      ip,
    });

    return {
      balance: toBalanceDto(balance),
      payments: rows.map((r) => ({
        id: r.id,
        visitId: r.visit_id ?? null,
        amountPaise: parsePaise(r.amount_paise),
        method: r.method,
        reversesId: r.reverses_id ?? null,
        reversed: r.reversed,
        receivedBy: r.received_by,
        paidAt: r.paid_at,
      })),
    };
  });
}
