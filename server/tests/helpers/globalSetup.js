import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import { runMigrations } from '../../scripts/migrate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '../..');

function withDbName(connectionString, dbName) {
  const url = new URL(connectionString);
  url.pathname = `/${dbName}`;
  return url.toString();
}

export default async function globalSetup() {
  dotenv.config({ path: path.join(serverRoot, '.env'), quiet: true });

  const ownerUrl = process.env.DATABASE_URL_OWNER;
  const appUrl = process.env.DATABASE_URL_APP;
  if (!ownerUrl || !appUrl) {
    throw new Error('DATABASE_URL_OWNER and DATABASE_URL_APP must be set in server/.env');
  }

  const maintenanceUrl = withDbName(ownerUrl, 'postgres');
  const testOwnerUrl = withDbName(ownerUrl, 'dental_test');
  const testAppUrl = withDbName(appUrl, 'dental_test');

  const client = new pg.Client({ connectionString: maintenanceUrl });
  await client.connect();
  try {
    await client.query('DROP DATABASE IF EXISTS dental_test WITH (FORCE)');
    await client.query('CREATE DATABASE dental_test');
  } finally {
    await client.end();
  }

  await runMigrations(testOwnerUrl);

  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL_OWNER = testOwnerUrl;
  process.env.DATABASE_URL_APP = testAppUrl;
  process.env.JWT_ACCESS_SECRET = 'test-jwt-secret-at-least-48-chars-long-0123456789abcdef';
  process.env.ALLOWED_ORIGINS = 'http://localhost:5173';
  process.env.S3_ENDPOINT = 'http://127.0.0.1:9000';
  process.env.S3_REGION = 'auto';
  process.env.S3_BUCKET = 'dental-media-test';
  process.env.S3_ACCESS_KEY_ID = 'test-access-key';
  process.env.S3_SECRET_ACCESS_KEY = 'test-secret-key';
  process.env.S3_FORCE_PATH_STYLE = 'true';
}
