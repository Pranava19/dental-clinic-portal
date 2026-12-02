import { z } from 'zod';
import { fdiSchema, isValidFdi } from '../../utils/fdi.js';
import { dateOnlySchema } from '../followups/schema.js';

const MIN_VISITED_AT_MS = Date.UTC(2000, 0, 1);

const isoDatetimeSchema = z
  .string()
  .refine((s) => /^\d{4}-\d{2}-\d{2}T/.test(s) && !Number.isNaN(Date.parse(s)), {
    message: 'Invalid ISO datetime',
  });

export const createVisitSchema = z
  .object({
    visitedAt: isoDatetimeSchema
      .refine((s) => Date.parse(s) >= MIN_VISITED_AT_MS, 'visitedAt cannot be before 2000-01-01')
      .refine(
        (s) => Date.parse(s) <= Date.now() + 24 * 60 * 60 * 1000,
        'visitedAt cannot be more than 24 hours in the future'
      )
      .optional(),
    planId: z.string().uuid('Invalid planId').optional(),
    stepId: z.string().uuid('Invalid stepId').optional(),
    teeth: z
      .array(fdiSchema)
      .max(32, 'Maximum 32 teeth')
      .refine((arr) => new Set(arr).size === arr.length, 'Duplicate teeth are not allowed')
      .default([]),
    nextSittingDate: dateOnlySchema.optional(),
    nextSittingNote: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((data) => !(data.stepId && !data.planId), {
    path: ['stepId'],
    message: 'stepId requires planId',
  })
  .refine((data) => !(data.nextSittingDate && !data.planId), {
    path: ['planId'],
    message: 'nextSittingDate requires planId',
  });

export const listVisitsQuerySchema = z
  .object({
    tooth: z
      .string()
      .regex(/^\d+$/, 'tooth must be a valid FDI integer')
      .transform(Number)
      .refine(isValidFdi, 'Invalid FDI tooth number')
      .optional(),
    limit: z
      .string()
      .regex(/^\d+$/, 'limit must be an integer')
      .transform(Number)
      .refine((n) => n >= 1 && n <= 100, 'limit must be between 1 and 100')
      .optional()
      .transform((val) => val ?? 50),
    before: isoDatetimeSchema.optional(),
  })
  .strict();

export const createNoteSchema = z
  .object({
    clinicalNotes: z.string().trim().max(10000).optional(),
    prescription: z.string().trim().max(10000).optional(),
    postOp: z.string().trim().max(10000).optional(),
  })
  .strict()
  .refine(
    (d) =>
      Boolean(
        (d.clinicalNotes && d.clinicalNotes.length > 0) ||
          (d.prescription && d.prescription.length > 0) ||
          (d.postOp && d.postOp.length > 0)
      ),
    'At least one non-empty note field is required'
  );

export const uuidParamSchema = z
  .object({
    id: z.string().uuid('Invalid id'),
  })
  .strict();
