import express from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole, tenantCtx } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createFollowUpSchema,
  listFollowUpsQuerySchema,
  updateFollowUpSchema,
  uuidParamSchema,
} from './schema.js';
import * as followUpsService from './service.js';

export const followUpsRouter = express.Router();
followUpsRouter.use(requireAuth);

followUpsRouter.get(
  '/',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(listFollowUpsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const result = await followUpsService.listFollowUps(tenantCtx(req), {
      actorId: req.auth.userId,
      bucket: req.validated.query.bucket,
      days: req.validated.query.days,
      limit: req.validated.query.limit,
      ip: req.ip,
    });
    res.status(200).json(result);
  })
);

followUpsRouter.patch(
  '/:id',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(uuidParamSchema, 'params'),
  validate(updateFollowUpSchema),
  asyncHandler(async (req, res) => {
    const result = await followUpsService.updateFollowUp(tenantCtx(req), {
      actorId: req.auth.userId,
      followUpId: req.validated.params.id,
      fields: req.validated.body,
      ip: req.ip,
    });
    res.status(200).json(result);
  })
);

export const patientFollowUpsRouter = express.Router();
patientFollowUpsRouter.use(requireAuth);

patientFollowUpsRouter.post(
  '/:id/follow-ups',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(uuidParamSchema, 'params'),
  validate(createFollowUpSchema),
  asyncHandler(async (req, res) => {
    const result = await followUpsService.createFollowUp(tenantCtx(req), {
      actorId: req.auth.userId,
      patientId: req.validated.params.id,
      input: req.validated.body,
      ip: req.ip,
    });
    res.status(201).json(result);
  })
);
