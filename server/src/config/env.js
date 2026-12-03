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
  JWT_ACCESS_SECRET: z
    .string({ required_error: 'JWT_ACCESS_SECRET is required' })
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(600),
  REFRESH_IDLE_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
  REFRESH_ABSOLUTE_SECONDS: z.coerce.number().int().min(300).max(604800).default(28800),
  LOGIN_MAX_FAILURES: z.coerce.number().int().min(1).max(50).default(5),
  LOGIN_LOCK_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
  ALLOWED_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((val) =>
      val
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    )
    .refine((arr) => arr.length > 0, 'ALLOWED_ORIGINS must contain at least one origin'),
  DEFAULT_COUNTRY_CODE: z
    .string()
    .regex(/^[1-9][0-9]{0,3}$/, 'DEFAULT_COUNTRY_CODE must be 1-4 digits without +')
    .default('91'),
  CLINIC_TIMEZONE: z
    .string()
    .default('Asia/Kolkata')
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat(undefined, { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, 'CLINIC_TIMEZONE must be a valid IANA timezone'),
  S3_ENDPOINT: z.string().min(1).default('http://127.0.0.1:9000'),
  S3_REGION: z.string().min(1).default('auto'),
  S3_BUCKET: z.string().min(1).default('dental-media'),
  S3_ACCESS_KEY_ID: z.string().min(1).default('minioadmin'),
  S3_SECRET_ACCESS_KEY: z.string().min(1).default('minioadmin_dev_pw'),
  S3_FORCE_PATH_STYLE: boolFromEnv(true),
  MEDIA_UPLOAD_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(600),
  MEDIA_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(300),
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
