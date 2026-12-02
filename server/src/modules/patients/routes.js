import express from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole, tenantCtx } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { createAlertSchema } from '../alerts/schema.js';
import * as alertsService from '../alerts/service.js';
import {
  createPatientSchema,
  patientIdParamSchema,
  searchPatientsQuerySchema,
  updatePatientSchema,
} from './schema.js';
import * as patientsService from './service.js';

export const patientsRouter = express.Router();

patientsRouter.use(requireAuth);

patientsRouter.post(
  '/',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(createPatientSchema),
  asyncHandler(async (req, res) => {
    const result = await patientsService.createPatient(tenantCtx(req), {
      actorId: req.auth.userId,
      input: req.validated.body,
      ip: req.ip,
    });
    res.status(201).json(result);
  })
);

patientsRouter.get(
  '/',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(searchPatientsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const result = await patientsService.searchPatients(tenantCtx(req), {
      actorId: req.auth.userId,
      by: req.validated.query.by,
      value: req.validated.query.value,
      ip: req.ip,
    });
    res.status(200).json(result);
  })
);

patientsRouter.get(
  '/:id',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(patientIdParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const result = await patientsService.getPatientProfile(tenantCtx(req), {
      actorId: req.auth.userId,
      patientId: req.validated.params.id,
      ip: req.ip,
    });
    res.status(200).json(result);
  })
);

patientsRouter.patch(
  '/:id',
  requireRole('DOCTOR', 'ASSISTANT'),
  validate(patientIdParamSchema, 'params'),
  validate(updatePatientSchema),
  asyncHandler(async (req, res) => {
    const result = await patientsService.updatePatient(tenantCtx(req), {
      actorId: req.auth.userId,
      patientId: req.validated.params.id,
      fields: req.validated.body,
      ip: req.ip,
    });
    res.status(200).json(result);
  })
);

patientsRouter.post(
  '/:id/alerts',
  requireRole('DOCTOR'),
  validate(patientIdParamSchema, 'params'),
  validate(createAlertSchema),
  asyncHandler(async (req, res) => {
    const result = await alertsService.createAlert(tenantCtx(req), {
      actorId: req.auth.userId,
      patientId: req.validated.params.id,
      input: req.validated.body,
      ip: req.ip,
    });
    res.status(201).json(result);
  })
);
