import { z } from 'zod';
import { isValidFdi } from '../../utils/fdi.js';

export const TOOTH_STATUSES = [
  'HEALTHY',
  'CARIES',
  'FILLED',
  'RCT_ONGOING',
  'CROWN_BRIDGE',
  'EXTRACTED',
  'IMPLANT',
];

export const ALL_FDI_TEETH = [
  11, 12, 13, 14, 15, 16, 17, 18,
  21, 22, 23, 24, 25, 26, 27, 28,
  31, 32, 33, 34, 35, 36, 37, 38,
  41, 42, 43, 44, 45, 46, 47, 48,
];

export const patientIdParamSchema = z
  .object({
    id: z.string().uuid('Invalid patient id'),
  })
  .strict();

export const toothParamSchema = z
  .object({
    id: z.string().uuid('Invalid patient id'),
    fdi: z
      .string()
      .regex(/^\d{2}$/, 'Invalid FDI tooth number')
      .transform(Number)
      .refine(isValidFdi, 'Invalid FDI tooth number (valid: 11-18, 21-28, 31-38, 41-48)'),
  })
  .strict();

export const createToothEventSchema = z
  .object({
    status: z.enum(TOOTH_STATUSES),
    note: z.string().trim().max(1000).optional(),
    visitId: z.string().uuid('Invalid visitId').optional(),
  })
  .strict();
