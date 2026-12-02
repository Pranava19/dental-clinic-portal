import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { withClinicOnly, withTenant } from '../../db/withTenant.js';
import { AppError, unauthorized } from '../../utils/errors.js';
import { getDummyHash, verifyPassword } from '../../utils/password.js';
import { writeAudit } from '../audit/queries.js';
import { hashRefreshToken, newRefreshToken, signAccessToken } from './tokens.js';
import * as queries from './queries.js';

function invalidCredentials() {
  return new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
}

function toPublicUser(user) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.full_name,
    role: user.role,
    clinicId: user.clinic_id,
  };
}

export async function login({ email, password, ip }) {
  const user = await queries.findUserByEmail(email);

  if (!user) {
    await verifyPassword(password, await getDummyHash());
    console.warn('[auth] login failed: unknown email');
    throw invalidCredentials();
  }

  const isLocked = user.locked_until && new Date(user.locked_until).getTime() > Date.now();
  if (!user.is_active || isLocked) {
    await withClinicOnly(user.clinic_id, async (client) => {
      await writeAudit(client, {
        actorId: user.id,
        actorRole: user.role,
        action: 'AUTH_LOGIN_BLOCKED',
        metadata: { reason: !user.is_active ? 'inactive' : 'locked' },
        ip,
      });
    });
    throw invalidCredentials();
  }

  const passwordValid = await verifyPassword(password, user.password_hash);
  if (!passwordValid) {
    await withClinicOnly(user.clinic_id, async (client) => {
      const updated = await queries.recordFailedLogin(
        client,
        user.id,
        env.LOGIN_MAX_FAILURES,
        env.LOGIN_LOCK_SECONDS
      );
      await writeAudit(client, {
        actorId: user.id,
        actorRole: user.role,
        action: 'AUTH_LOGIN_FAILED',
        metadata: { failedLogins: updated.failed_logins },
        ip,
      });
      if (updated.failed_logins >= env.LOGIN_MAX_FAILURES) {
        await writeAudit(client, {
          actorId: user.id,
          actorRole: user.role,
          action: 'AUTH_ACCOUNT_LOCKED',
          metadata: { lockedUntil: updated.locked_until },
          ip,
        });
      }
    });
    throw invalidCredentials();
  }

  const familyId = crypto.randomUUID();
  const refreshToken = newRefreshToken();
  const tokenHash = hashRefreshToken(refreshToken);
  const refreshExpiresAt = new Date(Date.now() + env.REFRESH_ABSOLUTE_SECONDS * 1000);

  await withClinicOnly(user.clinic_id, async (client) => {
    await queries.resetLoginFailures(client, user.id);
    await queries.insertRefreshSession(client, {
      userId: user.id,
      familyId,
      tokenHash,
      expiresAt: refreshExpiresAt,
    });
    await writeAudit(client, {
      actorId: user.id,
      actorRole: user.role,
      action: 'AUTH_LOGIN',
      ip,
    });
  });

  const accessToken = await signAccessToken({
    userId: user.id,
    clinicId: user.clinic_id,
    role: user.role,
  });

  return {
    user: toPublicUser(user),
    accessToken,
    refreshToken,
    refreshExpiresAt,
  };
}

export async function refresh({ refreshToken, ip }) {
  if (!refreshToken || typeof refreshToken !== 'string') {
    throw unauthorized('Unauthorized');
  }

  const tokenHash = hashRefreshToken(refreshToken);
  const session = await queries.findSessionByHash(tokenHash);
  if (!session) {
    throw unauthorized('Unauthorized');
  }

  const txResult = await withClinicOnly(session.clinic_id, async (client) => {
    const revoked = await queries.revokeSessionById(client, session.id);
    if (!revoked) {
      await queries.revokeFamily(client, session.family_id);
      await writeAudit(client, {
        actorId: session.user_id,
        action: 'AUTH_REFRESH_REUSE_DETECTED',
        metadata: { familyId: session.family_id },
        ip,
      });
      return { ok: false };
    }

    const now = Date.now();
    const familyStart = await queries.getFamilyStart(client, session.family_id);
    const absLimitMs = new Date(familyStart).getTime() + env.REFRESH_ABSOLUTE_SECONDS * 1000;
    const idleExpired =
      new Date(revoked.last_seen_at).getTime() + env.REFRESH_IDLE_SECONDS * 1000 < now;
    const sessionExpired = new Date(revoked.expires_at).getTime() < now;
    const absExpired = absLimitMs < now;

    const user = await queries.getUserById(client, session.user_id);
    if (sessionExpired || idleExpired || absExpired || !user || !user.is_active) {
      return { ok: false };
    }

    const newToken = newRefreshToken();
    const newHash = hashRefreshToken(newToken);
    const refreshExpiresAt = new Date(absLimitMs);

    await queries.insertRefreshSession(client, {
      userId: user.id,
      familyId: session.family_id,
      tokenHash: newHash,
      expiresAt: refreshExpiresAt,
    });
    await writeAudit(client, {
      actorId: user.id,
      actorRole: user.role,
      action: 'AUTH_REFRESH',
      ip,
    });

    return {
      ok: true,
      user,
      refreshToken: newToken,
      refreshExpiresAt,
    };
  });

  if (!txResult.ok) {
    throw unauthorized('Unauthorized');
  }

  const accessToken = await signAccessToken({
    userId: txResult.user.id,
    clinicId: txResult.user.clinic_id,
    role: txResult.user.role,
  });

  return {
    user: toPublicUser(txResult.user),
    accessToken,
    refreshToken: txResult.refreshToken,
    refreshExpiresAt: txResult.refreshExpiresAt,
  };
}

export async function logout({ refreshToken, ip }) {
  if (!refreshToken || typeof refreshToken !== 'string') {
    return;
  }

  const session = await queries.findSessionByHash(hashRefreshToken(refreshToken));
  if (!session) {
    return;
  }

  await withClinicOnly(session.clinic_id, async (client) => {
    await queries.revokeFamily(client, session.family_id);
    await writeAudit(client, {
      actorId: session.user_id,
      action: 'AUTH_LOGOUT',
      metadata: { familyId: session.family_id },
      ip,
    });
  });
}

export async function me(ctx, userId) {
  const row = await withTenant(ctx, (client) => queries.getUserAndClinic(client, userId));
  if (!row) {
    throw unauthorized('Unauthorized');
  }
  return {
    user: {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      role: row.role,
    },
    clinic: {
      id: row.clinic_id,
      name: row.clinic_name,
    },
  };
}
