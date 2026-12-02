import express from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole, tenantCtx } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createPaymentSchema,
  idempotencyHeaderSchema,
  reversePaymentSchema,
  uuidParamSchema,
} from './schema.js';
import * as paymentsService from './service.js';

export const planPaymentsRouter = express.Router();
planPaymentsRouter.use(requireAuth);

planPaymentsRouter.post(
  '/:id/payments',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(uuidParamSchema, 'params'),
  validate(idempotencyHeaderSchema, 'headers'),
  validate(createPaymentSchema),
  asyncHandler(async (req, res) => {
    const result = await paymentsService.recordPayment(tenantCtx(req), {
      actorId: req.auth.userId,
      planId: req.validated.params.id,
      idempotencyKey: req.validated.headers['idempotency-key'],
      input: req.validated.body,
      ip: req.ip,
    });
    if (result.replayed) {
      res.setHeader('Idempotent-Replayed', 'true');
    }
    res.status(result.replayed ? 200 : 201).json({
      payment: result.payment,
      balance: result.balance,
    });
  })
);

planPaymentsRouter.get(
  '/:id/payments',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(uuidParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const result = await paymentsService.listPlanPayments(tenantCtx(req), {
      actorId: req.auth.userId,
      planId: req.validated.params.id,
      ip: req.ip,
    });
    res.status(200).json(result);
  })
);

export const paymentsRouter = express.Router();
paymentsRouter.use(requireAuth);

paymentsRouter.post(
  '/:id/reversal',
  requireRole('DOCTOR'),
  validate(uuidParamSchema, 'params'),
  validate(reversePaymentSchema),
  asyncHandler(async (req, res) => {
    const result = await paymentsService.reversePayment(tenantCtx(req), {
      actorId: req.auth.userId,
      paymentId: req.validated.params.id,
      reasonCode: req.validated.body.reasonCode,
      ip: req.ip,
    });
    res.status(201).json(result);
  })
);
