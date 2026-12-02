import express from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole, tenantCtx } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createNoteSchema,
  createVisitSchema,
  listVisitsQuerySchema,
  uuidParamSchema,
} from './schema.js';
import * as visitsService from './service.js';

export const patientVisitsRouter = express.Router();
patientVisitsRouter.use(requireAuth);

patientVisitsRouter.post(
  '/:id/visits',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(uuidParamSchema, 'params'),
  validate(createVisitSchema),
  asyncHandler(async (req, res) => {
    const result = await visitsService.createVisit(tenantCtx(req), {
      actorId: req.auth.userId,
      patientId: req.validated.params.id,
      input: req.validated.body,
      ip: req.ip,
    });
    res.status(201).json(result);
  })
);

patientVisitsRouter.get(
  '/:id/visits',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(uuidParamSchema, 'params'),
  validate(listVisitsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const result = await visitsService.listVisits(tenantCtx(req), {
      actorId: req.auth.userId,
      patientId: req.validated.params.id,
      tooth: req.validated.query.tooth,
      limit: req.validated.query.limit,
      before: req.validated.query.before,
      ip: req.ip,
    });
    res.status(200).json(result);
  })
);

export const visitsRouter = express.Router();
visitsRouter.use(requireAuth);

visitsRouter.post(
  '/:id/notes',
  requireRole('DOCTOR'),
  validate(uuidParamSchema, 'params'),
  validate(createNoteSchema),
  asyncHandler(async (req, res) => {
    const result = await visitsService.createNote(tenantCtx(req), {
      actorId: req.auth.userId,
      visitId: req.validated.params.id,
      input: req.validated.body,
      ip: req.ip,
    });
    res.status(201).json(result);
  })
);
