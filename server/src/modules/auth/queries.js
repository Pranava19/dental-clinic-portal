import { queryNoTenant } from '../../db/withTenant.js';

export async function findUserByEmail(email) {
  const { rows } = await queryNoTenant('SELECT * FROM auth_find_user($1)', [email]);
  return rows[0] || null;
}

export async function findSessionByHash(tokenHash) {
  const { rows } = await queryNoTenant('SELECT * FROM auth_find_session($1)', [tokenHash]);
  return rows[0] || null;
}

export async function recordFailedLogin(client, userId, maxFailures, lockSeconds) {
  const { rows } = await client.query(
    `UPDATE users
     SET failed_logins = failed_logins + 1,
         locked_until = CASE
           WHEN failed_logins + 1 >= $2 THEN now() + make_interval(secs => $3)
           ELSE locked_until
         END
     WHERE id = $1
     RETURNING failed_logins, locked_until`,
    [userId, maxFailures, lockSeconds]
  );
  return rows[0];
}

export async function resetLoginFailures(client, userId) {
  await client.query(
    'UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1',
    [userId]
  );
}

export async function insertRefreshSession(client, { userId, familyId, tokenHash, expiresAt }) {
  await client.query(
    `INSERT INTO refresh_sessions (user_id, family_id, token_hash, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [userId, familyId, tokenHash, expiresAt]
  );
}

export async function revokeSessionById(client, sessionId) {
  const { rows } = await client.query(
    `UPDATE refresh_sessions
     SET revoked_at = now()
     WHERE id = $1 AND revoked_at IS NULL
     RETURNING *`,
    [sessionId]
  );
  return rows[0] || null;
}

export async function revokeFamily(client, familyId) {
  await client.query(
    `UPDATE refresh_sessions
     SET revoked_at = now()
     WHERE family_id = $1 AND revoked_at IS NULL`,
    [familyId]
  );
}

export async function getFamilyStart(client, familyId) {
  const { rows } = await client.query(
    'SELECT min(created_at) AS started_at FROM refresh_sessions WHERE family_id = $1',
    [familyId]
  );
  return rows[0]?.started_at || null;
}

export async function getUserById(client, userId) {
  const { rows } = await client.query(
    'SELECT id, clinic_id, email, full_name, role, is_active FROM users WHERE id = $1',
    [userId]
  );
  return rows[0] || null;
}

export async function getUserAndClinic(client, userId) {
  const { rows } = await client.query(
    `SELECT u.id, u.email, u.full_name, u.role, c.id AS clinic_id, c.name AS clinic_name
     FROM users u
     JOIN clinics c ON c.id = u.clinic_id
     WHERE u.id = $1`,
    [userId]
  );
  return rows[0] || null;
}
