import express from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole, tenantCtx } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  listMediaQuerySchema,
  requestUploadSchema,
  updateMediaSchema,
  uuidParamSchema,
} from './schema.js';
import * as mediaService from './service.js';

export const patientMediaRouter = express.Router();
patientMediaRouter.use(requireAuth);

patientMediaRouter.post(
  '/:id/media/uploads',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(uuidParamSchema, 'params'),
  validate(requestUploadSchema),
  asyncHandler(async (req, res) => {
    const result = await mediaService.requestUpload(tenantCtx(req), {
      actorId: req.auth.userId,
      patientId: req.validated.params.id,
      input: req.validated.body,
      ip: req.ip,
    });
    res.status(201).json(result);
  })
);

patientMediaRouter.get(
  '/:id/media',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(uuidParamSchema, 'params'),
  validate(listMediaQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const result = await mediaService.listMedia(tenantCtx(req), {
      actorId: req.auth.userId,
      patientId: req.validated.params.id,
      tooth: req.validated.query.tooth,
      kind: req.validated.query.kind,
      phase: req.validated.query.phase,
      ip: req.ip,
    });
    res.status(200).json(result);
  })
);

export const mediaRouter = express.Router();
mediaRouter.use(requireAuth);

mediaRouter.post(
  '/:id/confirm',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(uuidParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const result = await mediaService.confirmUpload(tenantCtx(req), {
      actorId: req.auth.userId,
      mediaId: req.validated.params.id,
      ip: req.ip,
    });
    res.status(200).json(result);
  })
);

mediaRouter.post(
  '/:id/access-url',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(uuidParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const result = await mediaService.createAccessUrl(tenantCtx(req), {
      actorId: req.auth.userId,
      mediaId: req.validated.params.id,
      ip: req.ip,
    });
    res.status(200).json(result);
  })
);

mediaRouter.patch(
  '/:id',
  requireRole('DOCTOR'),
  validate(uuidParamSchema, 'params'),
  validate(updateMediaSchema),
  asyncHandler(async (req, res) => {
    const result = await mediaService.updateMedia(tenantCtx(req), {
      actorId: req.auth.userId,
      mediaId: req.validated.params.id,
      fields: req.validated.body,
      ip: req.ip,
    });
    res.status(200).json(result);
  })
);

mediaRouter.delete(
  '/:id',
  requireRole('DOCTOR'),
  validate(uuidParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    await mediaService.deleteMedia(tenantCtx(req), {
      actorId: req.auth.userId,
      mediaId: req.validated.params.id,
      ip: req.ip,
    });
    res.status(204).end();
  })
);
