import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');
const migrationsDir = path.join(serverRoot, 'migrations');

export async function runMigrations(connectionString) {
  if (!connectionString) {
    throw new Error('Missing migration connection string (DATABASE_URL_OWNER)');
  }

  const client = new pg.Client({ connectionString });
  try {
    await client.connect();

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    const entries = await fs.readdir(migrationsDir);
    const files = entries
      .filter((f) => f.endsWith('.sql'))
      .sort((a, b) => a.localeCompare(b, 'en'));

    const { rows: appliedRows } = await client.query('SELECT filename FROM schema_migrations');
    const applied = new Set(appliedRows.map((r) => r.filename));

    let count = 0;
    for (const file of files) {
      if (applied.has(file)) {
        console.log(`Skipping ${file} (already applied)`);
        continue;
      }

      const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
      console.log(`Applying ${file}...`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
        await client.query('COMMIT');
        count += 1;
        console.log(`Applied ${file}`);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      }
    }

    console.log(count === 0 ? 'No pending migrations.' : `Done. Applied ${count} migration(s).`);
    return count;
  } finally {
    await client.end();
  }
}

const isCli =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCli) {
  dotenv.config({ path: path.join(serverRoot, '.env'), quiet: true });
  const targetUrl = process.argv[2] || process.env.DATABASE_URL_OWNER;
  runMigrations(targetUrl).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
