import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import { hashPassword } from '../src/utils/password.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(serverRoot, '.env'), quiet: true });

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run seed script in NODE_ENV=production');
  process.exit(1);
}

const seedPassword = process.env.SEED_PASSWORD;
if (!seedPassword || seedPassword.length < 12) {
  console.error('SEED_PASSWORD must be set and at least 12 characters long');
  process.exit(1);
}

const ownerUrl = process.env.DATABASE_URL_OWNER;
if (!ownerUrl) {
  console.error('DATABASE_URL_OWNER must be set');
  process.exit(1);
}

const client = new pg.Client({ connectionString: ownerUrl });

try {
  await client.connect();
  await client.query('BEGIN');

  let clinicId;
  const existingClinic = await client.query(
    'SELECT id FROM clinics WHERE name = $1 LIMIT 1',
    ['Demo Dental Clinic']
  );
  if (existingClinic.rows.length > 0) {
    clinicId = existingClinic.rows[0].id;
  } else {
    const inserted = await client.query(
      'INSERT INTO clinics (name) VALUES ($1) RETURNING id',
      ['Demo Dental Clinic']
    );
    clinicId = inserted.rows[0].id;
  }

  const passwordHash = await hashPassword(seedPassword);

  await client.query(
    `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
     VALUES ($1, 'doctor@demo.test', 'Dr. Demo Doctor', 'DOCTOR', $2)
     ON CONFLICT (email) DO NOTHING`,
    [clinicId, passwordHash]
  );

  await client.query(
    `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
     VALUES ($1, 'assistant@demo.test', 'Demo Assistant', 'ASSISTANT', $2)
     ON CONFLICT (email) DO NOTHING`,
    [clinicId, passwordHash]
  );

  await client.query('COMMIT');
  console.log('Seed completed for clinic:', clinicId);
} catch (err) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('Seed failed:', err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
