import express from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole, tenantCtx } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createToothEventSchema,
  patientIdParamSchema,
  toothParamSchema,
} from './schema.js';
import * as teethService from './service.js';

export const patientTeethRouter = express.Router();
patientTeethRouter.use(requireAuth);

patientTeethRouter.get(
  '/:id/teeth',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(patientIdParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const result = await teethService.getTeeth(tenantCtx(req), {
      actorId: req.auth.userId,
      patientId: req.validated.params.id,
      ip: req.ip,
    });
    res.status(200).json(result);
  })
);

patientTeethRouter.get(
  '/:id/teeth/:fdi',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(toothParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const result = await teethService.getToothHistory(tenantCtx(req), {
      actorId: req.auth.userId,
      patientId: req.validated.params.id,
      tooth: req.validated.params.fdi,
      ip: req.ip,
    });
    res.status(200).json(result);
  })
);

patientTeethRouter.post(
  '/:id/teeth/:fdi/events',
  requireRole('DOCTOR'),
  validate(toothParamSchema, 'params'),
  validate(createToothEventSchema),
  asyncHandler(async (req, res) => {
    const result = await teethService.recordToothEvent(tenantCtx(req), {
      actorId: req.auth.userId,
      patientId: req.validated.params.id,
      tooth: req.validated.params.fdi,
      input: req.validated.body,
      ip: req.ip,
    });
    res.status(201).json(result);
  })
);
