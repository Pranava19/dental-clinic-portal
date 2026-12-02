import { pool } from './pool.js';
import { AppError } from '../utils/errors.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_ROLES = new Set(['DOCTOR', 'ASSISTANT']);

/**
 * Executes `fn(client)` inside a transaction with transaction-local (SET LOCAL)
 * tenant and role context.
 */
export async function withTenant({ clinicId, role }, fn) {
  if (typeof clinicId !== 'string' || !UUID_RE.test(clinicId)) {
    throw new AppError(500, 'INTERNAL', 'Invalid tenant clinicId');
  }
  if (typeof role !== 'string' || !ALLOWED_ROLES.has(role)) {
    throw new AppError(500, 'INTERNAL', 'Invalid tenant role');
  }

  const client = await pool.connect();
  let destroyErr;
  try {
    await client.query('BEGIN');
    await client.query(
      "SELECT set_config('app.clinic_id', $1, true), set_config('app.role', $2, true), set_config('statement_timeout', '5000', true)",
      [clinicId, role]
    );
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      destroyErr = rollbackErr;
    }
    throw err;
  } finally {
    client.release(destroyErr);
  }
}

/**
 * For modules/auth internals ONLY (e.g., login failure tracking, refresh rotation, logout).
 * Sets app.clinic_id via SET LOCAL and leaves app.role unset.
 */
export async function withClinicOnly(clinicId, fn) {
  if (typeof clinicId !== 'string' || !UUID_RE.test(clinicId)) {
    throw new AppError(500, 'INTERNAL', 'Invalid tenant clinicId');
  }

  const client = await pool.connect();
  let destroyErr;
  try {
    await client.query('BEGIN');
    await client.query(
      "SELECT set_config('app.clinic_id', $1, true), set_config('statement_timeout', '5000', true)",
      [clinicId]
    );
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      destroyErr = rollbackErr;
    }
    throw err;
  } finally {
    client.release(destroyErr);
  }
}

/**
 * Pre-login SECURITY DEFINER lookups ONLY (auth_find_user, auth_find_session).
 * Nothing else may use queryNoTenant.
 */
export function queryNoTenant(text, params = []) {
  return pool.query(text, params);
}
