import { z } from 'zod';
import { paiseSchema } from '../../utils/money.js';

export const PLAN_STATUSES = ['ACTIVE', 'COMPLETED', 'CANCELLED'];
export const STEP_STATUSES = ['PENDING', 'DONE', 'SKIPPED'];

const stepInputSchema = z
  .object({
    title: z.string().trim().min(1, 'Step title is required').max(200),
  })
  .strict();

export const createPlanSchema = z
  .object({
    title: z.string().trim().min(2, 'Title must be at least 2 characters').max(200),
    diagnosis: z.string().trim().max(2000).optional(),
    estimatePaise: paiseSchema,
    steps: z.array(stepInputSchema).min(1, 'At least 1 step is required').max(20, 'Maximum 20 steps'),
  })
  .strict();

export const updatePlanSchema = z
  .object({
    title: z.string().trim().min(2).max(200).optional(),
    diagnosis: z.string().trim().max(2000).nullable().optional(),
    estimatePaise: paiseSchema.optional(),
    status: z.enum(PLAN_STATUSES).optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, 'At least one field must be provided');

export const addStepSchema = stepInputSchema;

export const updateStepSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    status: z.enum(STEP_STATUSES).optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, 'At least one field must be provided');

export const uuidParamSchema = z
  .object({
    id: z.string().uuid('Invalid id'),
  })
  .strict();
