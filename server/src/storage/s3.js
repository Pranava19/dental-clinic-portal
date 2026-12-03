import { S3Client } from '@aws-sdk/client-s3';
import { env } from '../config/env.js';

let defaultClient = null;
let testClientOverride = null;

export function buildS3Client() {
  return new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

export function getS3Client() {
  if (testClientOverride) {
    return testClientOverride;
  }
  if (!defaultClient) {
    defaultClient = buildS3Client();
  }
  return defaultClient;
}

export function setS3ClientForTests(mockClient) {
  testClientOverride = mockClient || null;
}
