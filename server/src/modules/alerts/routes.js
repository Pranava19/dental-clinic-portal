import express from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole, tenantCtx } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { alertIdParamSchema, updateAlertSchema } from './schema.js';
import * as alertsService from './service.js';

export const alertsRouter = express.Router();

alertsRouter.use(requireAuth);

alertsRouter.patch(
  '/:id',
  requireRole('DOCTOR'),
  validate(alertIdParamSchema, 'params'),
  validate(updateAlertSchema),
  asyncHandler(async (req, res) => {
    const result = await alertsService.updateAlert(tenantCtx(req), {
      actorId: req.auth.userId,
      alertId: req.validated.params.id,
      fields: req.validated.body,
      ip: req.ip,
    });
    res.status(200).json(result);
  })
);
