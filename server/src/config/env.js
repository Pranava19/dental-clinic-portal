import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(serverRoot, '.env'), quiet: true });

const boolFromEnv = (defaultVal) =>
  z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((val, ctx) => {
      if (val === undefined || val === '') return defaultVal;
      if (typeof val === 'boolean') return val;
      const normalized = val.trim().toLowerCase();
      if (normalized === 'true' || normalized === '1') return true;
      if (normalized === 'false' || normalized === '0') return false;
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Expected boolean ("true"/"false" or "1"/"0")',
      });
      return z.NEVER;
    });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL_APP: z
    .string({ required_error: 'DATABASE_URL_APP is required' })
    .min(1, 'DATABASE_URL_APP is required'),
  PG_POOL_MAX: z.coerce.number().int().min(1).max(100).default(5),
  PG_SSL: boolFromEnv(false),
  TRUST_PROXY: boolFromEnv(false),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues
    .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid environment configuration: ${issues}`);
}

const data = parsed.data;
export const env = Object.freeze({
  ...data,
  TRUST_PROXY: data.NODE_ENV === 'production' ? true : data.TRUST_PROXY,
});
