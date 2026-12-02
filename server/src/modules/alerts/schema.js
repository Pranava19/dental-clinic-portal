import { z } from 'zod';

export const ALERT_TYPES = [
  'DRUG_ALLERGY',
  'DIABETES',
  'HYPERTENSION',
  'BLOOD_THINNER',
  'ASTHMA',
  'PREGNANCY',
  'CUSTOM',
];

export const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH'];

export const DETAIL_REQUIRED_TYPES = new Set(['DRUG_ALLERGY', 'CUSTOM']);

export const createAlertSchema = z
  .object({
    type: z.enum(ALERT_TYPES),
    detail: z.string().trim().max(500).optional(),
    severity: z.enum(SEVERITIES).default('HIGH'),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (DETAIL_REQUIRED_TYPES.has(data.type) && (!data.detail || data.detail.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['detail'],
        message: 'Detail is required for DRUG_ALLERGY and CUSTOM alerts',
      });
    }
  });

export const updateAlertSchema = z
  .object({
    detail: z.string().trim().max(500).nullable().optional(),
    severity: z.enum(SEVERITIES).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, 'At least one field must be provided');

export const alertIdParamSchema = z
  .object({
    id: z.string().uuid('Invalid alert id'),
  })
  .strict();
