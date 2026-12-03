import { z } from 'zod';
import { fdiSchema, isValidFdi } from '../../utils/fdi.js';

export const MEDIA_KINDS = ['VIDEO', 'PHOTO', 'XRAY'];
export const MEDIA_PHASES = ['PRE_OP', 'POST_OP', 'OTHER'];

export const MAX_VIDEO_BYTES = 209_715_200; // 200 MB
export const MAX_IMAGE_BYTES = 15_728_640; // 15 MB

const ALLOWED_MIMES_BY_KIND = {
  VIDEO: new Set(['video/mp4', 'video/webm']),
  PHOTO: new Set(['image/jpeg', 'image/png', 'image/webp']),
  XRAY: new Set(['image/jpeg', 'image/png', 'image/webp']),
};

const teethArraySchema = z
  .array(fdiSchema)
  .max(32, 'Maximum 32 teeth')
  .refine((arr) => new Set(arr).size === arr.length, 'Duplicate teeth are not allowed');

export const requestUploadSchema = z
  .object({
    kind: z.enum(MEDIA_KINDS),
    mimeType: z.string().min(1).max(100),
    sizeBytes: z.number().int().min(1),
    phase: z.enum(MEDIA_PHASES).default('OTHER'),
    visitId: z.string().uuid('Invalid visitId').optional(),
    teeth: teethArraySchema.default([]),
  })
  .strict()
  .superRefine((data, ctx) => {
    const allowed = ALLOWED_MIMES_BY_KIND[data.kind];
    if (!allowed.has(data.mimeType)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mimeType'],
        message: `mimeType ${data.mimeType} is not allowed for kind ${data.kind}`,
      });
    }
    const maxBytes = data.kind === 'VIDEO' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
    if (data.sizeBytes > maxBytes) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sizeBytes'],
        message: `sizeBytes exceeds maximum ${maxBytes} bytes for kind ${data.kind}`,
      });
    }
  });

export const listMediaQuerySchema = z
  .object({
    tooth: z
      .string()
      .regex(/^\d{2}$/, 'Invalid FDI tooth number')
      .transform(Number)
      .refine(isValidFdi, 'Invalid FDI tooth number')
      .optional(),
    kind: z.enum(MEDIA_KINDS).optional(),
    phase: z.enum(MEDIA_PHASES).optional(),
  })
  .strict();

export const updateMediaSchema = z
  .object({
    phase: z.enum(MEDIA_PHASES).optional(),
    teeth: teethArraySchema.optional(),
    sharedWithPatient: z.boolean().optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, 'At least one field must be provided');

export const uuidParamSchema = z
  .object({
    id: z.string().uuid('Invalid id'),
  })
  .strict();
