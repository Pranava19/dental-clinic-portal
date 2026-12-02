import { z } from 'zod';
import { env } from '../../config/env.js';
import { normalizePhone } from '../../utils/phone.js';

const fullNameSchema = z
  .string()
  .trim()
  .transform((s) => s.replace(/\s+/g, ' '))
  .refine((s) => s.length >= 2 && s.length <= 120, 'Full name must be 2 to 120 characters');

const dobSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'dob must be YYYY-MM-DD')
  .refine((s) => {
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m - 1 &&
      dt.getUTCDate() === d
    );
  }, 'dob must be a valid calendar date')
  .refine((s) => s >= '1900-01-01', 'dob cannot be before 1900-01-01')
  .refine((s) => s <= new Date().toISOString().slice(0, 10), 'dob cannot be in the future');

const sexSchema = z.enum(['F', 'M', 'OTHER']);

const phoneSchema = z
  .string()
  .min(1)
  .max(32)
  .transform((val, ctx) => {
    const normalized = normalizePhone(val, env.DEFAULT_COUNTRY_CODE);
    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid phone number',
      });
      return z.NEVER;
    }
    return normalized;
  });

const addressSchema = z.string().trim().max(500);

export const createPatientSchema = z
  .object({
    fullName: fullNameSchema,
    dob: dobSchema.optional(),
    sex: sexSchema.optional(),
    phone: phoneSchema,
    address: addressSchema.optional(),
  })
  .strict();

export const updatePatientSchema = z
  .object({
    fullName: fullNameSchema.optional(),
    dob: dobSchema.nullable().optional(),
    sex: sexSchema.nullable().optional(),
    phone: phoneSchema.optional(),
    address: addressSchema.nullable().optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, 'At least one field must be provided');

export const patientIdParamSchema = z
  .object({
    id: z.string().uuid('Invalid patient id'),
  })
  .strict();

export const searchPatientsQuerySchema = z
  .object({
    regNo: z.string().optional(),
    phone: z.string().optional(),
    name: z.string().optional(),
  })
  .strict()
  .transform((q, ctx) => {
    const keys = ['regNo', 'phone', 'name'].filter((k) => q[k] !== undefined);
    if (keys.length !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide exactly one of regNo, phone, or name',
      });
      return z.NEVER;
    }

    const by = keys[0];
    if (by === 'regNo') {
      const val = q.regNo.trim().toUpperCase();
      if (!/^DN-\d{4}-\d{4,}$/.test(val)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['regNo'],
          message: 'Invalid registration number format',
        });
        return z.NEVER;
      }
      return { by: 'regNo', value: val };
    }

    if (by === 'phone') {
      const normalized = normalizePhone(q.phone, env.DEFAULT_COUNTRY_CODE);
      if (!normalized) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['phone'],
          message: 'Invalid phone number',
        });
        return z.NEVER;
      }
      return { by: 'phone', value: normalized };
    }

    const trimmed = q.name.trim();
    if (trimmed.length < 3 || trimmed.length > 120) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['name'],
        message: 'Name query must be 3 to 120 characters',
      });
      return z.NEVER;
    }
    return { by: 'name', value: trimmed };
  });
