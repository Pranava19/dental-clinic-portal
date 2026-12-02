import { z } from 'zod';
import { MAX_PAISE } from '../../utils/money.js';

export const PAYMENT_METHODS = ['CASH', 'UPI', 'CARD', 'OTHER'];
export const REVERSAL_REASONS = ['DATA_ENTRY_ERROR', 'DUPLICATE', 'REFUND', 'OTHER'];

export const idempotencyHeaderSchema = z.object({
  'idempotency-key': z
    .string({ required_error: 'Idempotency-Key header is required' })
    .uuid('Idempotency-Key must be a valid UUID')
    .transform((s) => s.toLowerCase()),
});

export const createPaymentSchema = z
  .object({
    amountPaise: z
      .number({
        required_error: 'amountPaise is required',
        invalid_type_error: 'amountPaise must be an integer',
      })
      .int('amountPaise must be an integer')
      .min(1, 'amountPaise must be at least 1')
      .max(MAX_PAISE, `amountPaise cannot exceed ${MAX_PAISE}`),
    method: z.enum(PAYMENT_METHODS),
    visitId: z.string().uuid('Invalid visitId').optional(),
  })
  .strict();

export const reversePaymentSchema = z
  .object({
    reasonCode: z.enum(REVERSAL_REASONS),
  })
  .strict();

export const uuidParamSchema = z
  .object({
    id: z.string().uuid('Invalid id'),
  })
  .strict();
