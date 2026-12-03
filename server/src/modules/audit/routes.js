import express from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole, tenantCtx } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { listAuditLogsQuerySchema } from './schema.js';
import * as auditService from './service.js';

export const auditRouter = express.Router();

auditRouter.use(requireAuth, requireRole('DOCTOR'));

auditRouter.get(
  '/',
  validate(listAuditLogsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const result = await auditService.listAuditLogs(tenantCtx(req), req.validated.query);
    res.status(200).json(result);
  })
);
