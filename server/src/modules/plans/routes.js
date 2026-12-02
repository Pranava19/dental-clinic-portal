import express from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole, tenantCtx } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  addStepSchema,
  createPlanSchema,
  updatePlanSchema,
  updateStepSchema,
  uuidParamSchema,
} from './schema.js';
import * as plansService from './service.js';

export const patientPlansRouter = express.Router();
patientPlansRouter.use(requireAuth);

patientPlansRouter.get(
  '/:id/plans',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(uuidParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const result = await plansService.listPlans(tenantCtx(req), {
      actorId: req.auth.userId,
      patientId: req.validated.params.id,
      ip: req.ip,
    });
    res.status(200).json(result);
  })
);

patientPlansRouter.post(
  '/:id/plans',
  requireRole('DOCTOR'),
  validate(uuidParamSchema, 'params'),
  validate(createPlanSchema),
  asyncHandler(async (req, res) => {
    const result = await plansService.createPlan(tenantCtx(req), {
      actorId: req.auth.userId,
      patientId: req.validated.params.id,
      input: req.validated.body,
      ip: req.ip,
    });
    res.status(201).json(result);
  })
);

export const plansRouter = express.Router();
plansRouter.use(requireAuth);

plansRouter.patch(
  '/:id',
  requireRole('DOCTOR'),
  validate(uuidParamSchema, 'params'),
  validate(updatePlanSchema),
  asyncHandler(async (req, res) => {
    const result = await plansService.updatePlan(tenantCtx(req), {
      actorId: req.auth.userId,
      planId: req.validated.params.id,
      fields: req.validated.body,
      ip: req.ip,
    });
    res.status(200).json(result);
  })
);

plansRouter.post(
  '/:id/steps',
  requireRole('DOCTOR'),
  validate(uuidParamSchema, 'params'),
  validate(addStepSchema),
  asyncHandler(async (req, res) => {
    const result = await plansService.addStep(tenantCtx(req), {
      actorId: req.auth.userId,
      planId: req.validated.params.id,
      title: req.validated.body.title,
      ip: req.ip,
    });
    res.status(201).json(result);
  })
);

export const planStepsRouter = express.Router();
planStepsRouter.use(requireAuth);

planStepsRouter.patch(
  '/:id',
  requireRole('DOCTOR'),
  validate(uuidParamSchema, 'params'),
  validate(updateStepSchema),
  asyncHandler(async (req, res) => {
    const result = await plansService.updateStep(tenantCtx(req), {
      actorId: req.auth.userId,
      stepId: req.validated.params.id,
      fields: req.validated.body,
      ip: req.ip,
    });
    res.status(200).json(result);
  })
);
