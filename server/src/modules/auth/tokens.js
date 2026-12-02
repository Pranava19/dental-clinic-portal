import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { env } from '../../config/env.js';
import { unauthorized } from '../../utils/errors.js';

const ISSUER = 'dental-portal';
const AUDIENCE = 'dental-portal-api';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_ROLES = new Set(['DOCTOR', 'ASSISTANT']);

const secretKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);

export async function signAccessToken({ userId, clinicId, role }) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ cid: clinicId, role })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + env.ACCESS_TOKEN_TTL_SECONDS)
    .sign(secretKey);
}

export async function verifyAccessToken(token) {
  if (typeof token !== 'string' || token.length === 0) {
    throw unauthorized('Unauthorized');
  }
  try {
    const { payload } = await jwtVerify(token, secretKey, {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE,
      clockTolerance: 5,
    });

    const userId = payload.sub;
    const clinicId = payload.cid;
    const role = payload.role;

    if (
      typeof userId !== 'string' ||
      !UUID_RE.test(userId) ||
      typeof clinicId !== 'string' ||
      !UUID_RE.test(clinicId) ||
      typeof role !== 'string' ||
      !ALLOWED_ROLES.has(role)
    ) {
      throw unauthorized('Unauthorized');
    }

    return { userId, clinicId, role };
  } catch {
    throw unauthorized('Unauthorized');
  }
}

export function newRefreshToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashRefreshToken(token) {
  return crypto.createHash('sha256').update(token).digest();
}
