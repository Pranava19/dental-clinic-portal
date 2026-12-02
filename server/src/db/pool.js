import pg from 'pg';
import { env } from '../config/env.js';

export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL_APP,
  max: env.PG_POOL_MAX,
  idleTimeoutMillis: 10000,
  connectionTimeoutMillis: 5000,
  ssl: env.PG_SSL ? { rejectUnauthorized: false } : false,
});

pool.on('error', (err) => {
  console.error('[pg-pool] idle client error:', err);
});

export async function closePool() {
  await pool.end();
}
