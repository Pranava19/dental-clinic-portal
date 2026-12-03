import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env.js';
import { getS3Client } from './s3.js';

export async function createPresignedPut({
  objectKey,
  mimeType,
  sizeBytes,
  expiresIn = env.MEDIA_UPLOAD_TTL_SECONDS,
}) {
  const command = new PutObjectCommand({
    Bucket: env.S3_BUCKET,
    Key: objectKey,
    ContentType: mimeType,
    ContentLength: sizeBytes,
  });

  return getSignedUrl(getS3Client(), command, {
    expiresIn,
    signableHeaders: new Set(['content-type', 'content-length']),
  });
}

export async function createPresignedGet({
  objectKey,
  mimeType,
  expiresIn = env.MEDIA_ACCESS_TTL_SECONDS,
}) {
  const command = new GetObjectCommand({
    Bucket: env.S3_BUCKET,
    Key: objectKey,
    ResponseContentType: mimeType,
  });

  return getSignedUrl(getS3Client(), command, { expiresIn });
}
