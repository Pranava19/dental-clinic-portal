import crypto from 'node:crypto';
import pg from 'pg';

let ownerPool = null;
let verifiedTestDb = false;

function getOwnerPool() {
  if (!ownerPool) {
    const conn = process.env.DATABASE_URL_OWNER;
    if (!conn) {
      throw new Error('DATABASE_URL_OWNER is not set in test environment');
    }
    ownerPool = new pg.Pool({ connectionString: conn, max: 3 });
  }
  return ownerPool;
}

async function assertTestDatabase(pool) {
  if (verifiedTestDb) return;
  const { rows } = await pool.query('SELECT current_database() AS db');
  if (rows[0]?.db !== 'dental_test') {
    throw new Error(`Refusing to run test helper against non-test database: ${rows[0]?.db}`);
  }
  verifiedTestDb = true;
}

export async function ownerQuery(text, params = []) {
  const pool = getOwnerPool();
  await assertTestDatabase(pool);
  return pool.query(text, params);
}

export async function closeOwnerPool() {
  if (ownerPool) {
    await ownerPool.end();
    ownerPool = null;
    verifiedTestDb = false;
  }
}

export async function seedTwoClinics() {
  const tag = crypto.randomUUID().slice(0, 8);

  const clinicA = (
    await ownerQuery('INSERT INTO clinics (name) VALUES ($1) RETURNING id, name', [
      `Clinic A ${tag}`,
    ])
  ).rows[0];
  const clinicB = (
    await ownerQuery('INSERT INTO clinics (name) VALUES ($1) RETURNING id, name', [
      `Clinic B ${tag}`,
    ])
  ).rows[0];

  const doctorA = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, $3, 'DOCTOR', 'test_hash') RETURNING id, clinic_id, role, email`,
      [clinicA.id, `doc-a-${tag}@example.test`, 'Dr. Asha Rao']
    )
  ).rows[0];

  const assistantA = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, $3, 'ASSISTANT', 'test_hash') RETURNING id, clinic_id, role, email`,
      [clinicA.id, `asst-a-${tag}@example.test`, 'Ravi Verma']
    )
  ).rows[0];

  const doctorB = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, $3, 'DOCTOR', 'test_hash') RETURNING id, clinic_id, role, email`,
      [clinicB.id, `doc-b-${tag}@example.test`, 'Dr. Vikram Mehta']
    )
  ).rows[0];

  const assistantB = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash)
       VALUES ($1, $2, $3, 'ASSISTANT', 'test_hash') RETURNING id, clinic_id, role, email`,
      [clinicB.id, `asst-b-${tag}@example.test`, 'Neha Joshi']
    )
  ).rows[0];

  const patientA1 = (
    await ownerQuery(
      `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
       VALUES ($1, $2, $3, $4) RETURNING id, clinic_id, reg_no, full_name`,
      [clinicA.id, `Patient A1 ${tag}`, `+91980000${String(Math.floor(1000 + Math.random() * 8999))}`, doctorA.id]
    )
  ).rows[0];

  const patientB1 = (
    await ownerQuery(
      `INSERT INTO patients (clinic_id, full_name, phone_e164, created_by)
       VALUES ($1, $2, $3, $4) RETURNING id, clinic_id, reg_no, full_name`,
      [clinicB.id, `Patient B1 ${tag}`, `+91990000${String(Math.floor(1000 + Math.random() * 8999))}`, doctorB.id]
    )
  ).rows[0];

  return {
    clinicA,
    clinicB,
    doctorA,
    assistantA,
    doctorB,
    assistantB,
    patientsA: [patientA1],
    patientsB: [patientB1],
  };
}
