import { z } from 'zod';

export const FOLLOWUP_KINDS = ['SITTING', 'RECALL', 'CHECKUP'];
export const FOLLOWUP_BUCKETS = ['overdue', 'today', 'upcoming'];
export const FOLLOWUP_UPDATE_STATUSES = ['DONE', 'CANCELLED'];

export const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')
  .refine((s) => {
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }, 'Date must be a valid calendar date');

export const listFollowUpsQuerySchema = z
  .object({
    bucket: z.enum(FOLLOWUP_BUCKETS),
    days: z
      .string()
      .regex(/^\d+$/, 'days must be an integer')
      .transform(Number)
      .refine((n) => n >= 1 && n <= 90, 'days must be between 1 and 90')
      .optional()
      .transform((val) => val ?? 14),
    limit: z
      .string()
      .regex(/^\d+$/, 'limit must be an integer')
      .transform(Number)
      .refine((n) => n >= 1 && n <= 200, 'limit must be between 1 and 200')
      .optional()
      .transform((val) => val ?? 100),
  })
  .strict();

export const createFollowUpSchema = z
  .object({
    kind: z.enum(FOLLOWUP_KINDS),
    dueDate: dateOnlySchema,
    planId: z.string().uuid('Invalid planId').optional(),
    sourceVisitId: z.string().uuid('Invalid sourceVisitId').optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((d) => !(d.kind === 'SITTING' && !d.planId), {
    path: ['planId'],
    message: 'SITTING follow-up requires planId',
  });

export const updateFollowUpSchema = z
  .object({
    dueDate: dateOnlySchema.optional(),
    status: z.enum(FOLLOWUP_UPDATE_STATUSES).optional(),
    note: z.string().trim().max(500).nullable().optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, 'At least one field must be provided');

export const uuidParamSchema = z
  .object({
    id: z.string().uuid('Invalid id'),
  })
  .strict();
