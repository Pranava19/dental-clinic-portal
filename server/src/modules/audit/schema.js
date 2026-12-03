import { z } from 'zod';

const dateOrIsoSchema = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), 'Invalid date or ISO timestamp');

export const listAuditLogsQuerySchema = z
  .object({
    patientId: z.string().uuid('Invalid patientId').optional(),
    action: z.string().trim().min(1).max(64).optional(),
    from: dateOrIsoSchema.optional(),
    to: dateOrIsoSchema.optional(),
    beforeId: z
      .string()
      .regex(/^[1-9][0-9]*$/, 'beforeId must be a positive integer')
      .optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();
