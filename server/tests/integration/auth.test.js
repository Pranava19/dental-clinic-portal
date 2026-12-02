import crypto from 'node:crypto';
import { SignJWT } from 'jose';
import request from 'supertest';
import { app } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { closePool } from '../../src/db/pool.js';
import { buildCookieOptions } from '../../src/modules/auth/cookies.js';
import { hashPassword } from '../../src/utils/password.js';
import { closeOwnerPool, ownerQuery } from '../helpers/db.js';

const ORIGIN = 'http://localhost:5173';
const TEST_PASS = 'ClinicTestPass!2026';

let passwordHash;

beforeAll(async () => {
  passwordHash = await hashPassword(TEST_PASS);
});

afterAll(async () => {
  await closePool();
  await closeOwnerPool();
});

async function createTestUser({ role = 'DOCTOR', isActive = true } = {}) {
  const tag = crypto.randomUUID().slice(0, 8);
  const clinic = (
    await ownerQuery('INSERT INTO clinics (name) VALUES ($1) RETURNING id, name', [
      `Auth Clinic ${tag}`,
    ])
  ).rows[0];

  const user = (
    await ownerQuery(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash, is_active)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, clinic_id, email, full_name, role, is_active`,
      [clinic.id, `user-${tag}@example.test`, `Dr. Auth ${tag}`, role, passwordHash, isActive]
    )
  ).rows[0];

  return { clinic, user };
}

function extractCookies(res) {
  const setCookie = res.headers['set-cookie'] || [];
  const map = {};
  for (const header of setCookie) {
    const [pair] = header.split(';');
    const eq = pair.indexOf('=');
    const name = pair.slice(0, eq);
    const val = pair.slice(eq + 1);
    map[name] = { raw: header, value: val };
  }
  return map;
}

describe('Auth endpoints & security invariants', () => {
  test('1. login success sets HttpOnly Strict cookies with expected paths and no token/hash in JSON', async () => {
    const { clinic, user } = await createTestUser();

    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: user.email, password: TEST_PASS });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        clinicId: clinic.id,
      },
    });

    const jsonStr = JSON.stringify(res.body);
    expect(jsonStr).not.toContain('password_hash');
    expect(jsonStr).not.toContain('accessToken');
    expect(jsonStr).not.toContain('refreshToken');

    const cookies = extractCookies(res);
    expect(cookies.access_token).toBeDefined();
    expect(cookies.refresh_token).toBeDefined();
    expect(cookies.access_token.raw).toMatch(/HttpOnly/i);
    expect(cookies.access_token.raw).toMatch(/SameSite=Strict/i);
    expect(cookies.access_token.raw).toMatch(/Path=\/api\/v1(?:;|$)/i);
    expect(cookies.refresh_token.raw).toMatch(/HttpOnly/i);
    expect(cookies.refresh_token.raw).toMatch(/SameSite=Strict/i);
    expect(cookies.refresh_token.raw).toMatch(/Path=\/api\/v1\/auth(?:;|$)/i);
  });

  test('2. wrong password and unknown email return byte-identical 401 bodies', async () => {
    const { user } = await createTestUser();

    const wrongPassRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: user.email, password: 'WrongPassword123!' });

    const unknownEmailRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: `nobody-${crypto.randomUUID()}@example.test`, password: 'WrongPassword123!' });

    expect(wrongPassRes.status).toBe(401);
    expect(unknownEmailRes.status).toBe(401);
    expect(wrongPassRes.text).toBe(unknownEmailRes.text);
  });

  test('3. lockout after LOGIN_MAX_FAILURES, unlocks after locked_until passes, inactive user blocked', async () => {
    const { user } = await createTestUser();

    for (let i = 0; i < env.LOGIN_MAX_FAILURES; i += 1) {
      const failRes = await request(app)
        .post('/api/v1/auth/login')
        .set('Origin', ORIGIN)
        .send({ email: user.email, password: 'BadPassword!' });
      expect(failRes.status).toBe(401);
    }

    const dbUser = (
      await ownerQuery('SELECT failed_logins, locked_until FROM users WHERE id = $1', [user.id])
    ).rows[0];
    expect(dbUser.failed_logins).toBe(env.LOGIN_MAX_FAILURES);
    expect(dbUser.locked_until).not.toBeNull();

    const blockedRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: user.email, password: TEST_PASS });
    expect(blockedRes.status).toBe(401);

    await ownerQuery("UPDATE users SET locked_until = now() - interval '1 minute' WHERE id = $1", [
      user.id,
    ]);

    const okRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: user.email, password: TEST_PASS });
    expect(okRes.status).toBe(200);

    const afterUser = (
      await ownerQuery('SELECT failed_logins, locked_until FROM users WHERE id = $1', [user.id])
    ).rows[0];
    expect(afterUser.failed_logins).toBe(0);
    expect(afterUser.locked_until).toBeNull();

    const { user: inactiveUser } = await createTestUser({ isActive: false });
    const inactiveRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: inactiveUser.email, password: TEST_PASS });
    expect(inactiveRes.status).toBe(401);
  });

  test('4. /me returns user and clinic with valid cookie; rejects missing/tampered/expired/wrong-secret/alg-none/bad-role tokens', async () => {
    const { clinic, user } = await createTestUser();

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: user.email, password: TEST_PASS });
    const accessToken = extractCookies(loginRes).access_token.value;

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', [`access_token=${accessToken}`]);
    expect(meRes.status).toBe(200);
    expect(meRes.body).toEqual({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
      },
      clinic: {
        id: clinic.id,
        name: clinic.name,
      },
    });

    // No cookie
    expect((await request(app).get('/api/v1/auth/me')).status).toBe(401);

    // Tampered (flip first char of signature, avoiding base64url trailing padding bits)
    const jwtParts = accessToken.split('.');
    const sigFirst = jwtParts[2][0] === 'A' ? 'B' : 'A';
    const tampered = `${jwtParts[0]}.${jwtParts[1]}.${sigFirst}${jwtParts[2].slice(1)}`;
    expect(
      (await request(app).get('/api/v1/auth/me').set('Cookie', [`access_token=${tampered}`])).status
    ).toBe(401);

    // Expired
    const secretKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
    const pastExp = Math.floor(Date.now() / 1000) - 60;
    const expiredToken = await new SignJWT({ cid: clinic.id, role: 'DOCTOR' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer('dental-portal')
      .setAudience('dental-portal-api')
      .setIssuedAt(pastExp - 60)
      .setExpirationTime(pastExp)
      .sign(secretKey);
    expect(
      (await request(app).get('/api/v1/auth/me').set('Cookie', [`access_token=${expiredToken}`]))
        .status
    ).toBe(401);

    // Wrong secret
    const wrongSecretToken = await new SignJWT({ cid: clinic.id, role: 'DOCTOR' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer('dental-portal')
      .setAudience('dental-portal-api')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(new TextEncoder().encode('wrong-secret-at-least-32-chars-long-00000'));
    expect(
      (
        await request(app)
          .get('/api/v1/auth/me')
          .set('Cookie', [`access_token=${wrongSecretToken}`])
      ).status
    ).toBe(401);

    // alg: none
    const hdr = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const pld = Buffer.from(
      JSON.stringify({
        sub: user.id,
        cid: clinic.id,
        role: 'DOCTOR',
        iss: 'dental-portal',
        aud: 'dental-portal-api',
        exp: Math.floor(Date.now() / 1000) + 600,
      })
    ).toString('base64url');
    const noneToken = `${hdr}.${pld}.`;
    expect(
      (await request(app).get('/api/v1/auth/me').set('Cookie', [`access_token=${noneToken}`])).status
    ).toBe(401);

    // Bad role claim
    const badRoleToken = await new SignJWT({ cid: clinic.id, role: 'SUPERADMIN' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer('dental-portal')
      .setAudience('dental-portal-api')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(secretKey);
    expect(
      (await request(app).get('/api/v1/auth/me').set('Cookie', [`access_token=${badRoleToken}`]))
        .status
    ).toBe(401);
  });

  test('5. refresh rotation issues new cookies and reuse revokes entire family + audits', async () => {
    const { clinic, user } = await createTestUser();

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: user.email, password: TEST_PASS });
    const oldRefresh = extractCookies(loginRes).refresh_token.value;

    const refRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set('Cookie', [`refresh_token=${oldRefresh}`]);
    expect(refRes.status).toBe(200);

    const newCookies = extractCookies(refRes);
    expect(newCookies.access_token.value).toBeTruthy();
    expect(newCookies.refresh_token.value).not.toBe(oldRefresh);

    // New access token works
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', [`access_token=${newCookies.access_token.value}`]);
    expect(meRes.status).toBe(200);

    // Replay OLD refresh token -> 401 and revokes family
    const replayRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set('Cookie', [`refresh_token=${oldRefresh}`]);
    expect(replayRes.status).toBe(401);

    // NEW refresh token now also fails because family was revoked
    const afterRevokeRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set('Cookie', [`refresh_token=${newCookies.refresh_token.value}`]);
    expect(afterRevokeRes.status).toBe(401);

    const audits = (
      await ownerQuery(
        "SELECT action FROM audit_logs WHERE clinic_id = $1 AND actor_id = $2 AND action = 'AUTH_REFRESH_REUSE_DETECTED'",
        [clinic.id, user.id]
      )
    ).rows;
    expect(audits.length).toBeGreaterThanOrEqual(1);
  });

  test('6. refresh rejects idle expiry, absolute expiry, deactivated user, and reflects DB role change', async () => {
    // Idle expiry
    const { user: u1 } = await createTestUser();
    const l1 = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: u1.email, password: TEST_PASS });
    const r1 = extractCookies(l1).refresh_token.value;
    await ownerQuery(
      "UPDATE refresh_sessions SET last_seen_at = now() - interval '20 minutes' WHERE user_id = $1",
      [u1.id]
    );
    expect(
      (
        await request(app)
          .post('/api/v1/auth/refresh')
          .set('Origin', ORIGIN)
          .set('Cookie', [`refresh_token=${r1}`])
      ).status
    ).toBe(401);

    // Absolute expiry
    const { user: u2 } = await createTestUser();
    const l2 = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: u2.email, password: TEST_PASS });
    const r2 = extractCookies(l2).refresh_token.value;
    await ownerQuery(
      "UPDATE refresh_sessions SET created_at = now() - interval '9 hours' WHERE user_id = $1",
      [u2.id]
    );
    expect(
      (
        await request(app)
          .post('/api/v1/auth/refresh')
          .set('Origin', ORIGIN)
          .set('Cookie', [`refresh_token=${r2}`])
      ).status
    ).toBe(401);

    // Deactivated user
    const { user: u3 } = await createTestUser();
    const l3 = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: u3.email, password: TEST_PASS });
    const r3 = extractCookies(l3).refresh_token.value;
    await ownerQuery('UPDATE users SET is_active = false WHERE id = $1', [u3.id]);
    expect(
      (
        await request(app)
          .post('/api/v1/auth/refresh')
          .set('Origin', ORIGIN)
          .set('Cookie', [`refresh_token=${r3}`])
      ).status
    ).toBe(401);

    // Role change in DB reflected on next refresh
    const { user: u4 } = await createTestUser({ role: 'ASSISTANT' });
    const l4 = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: u4.email, password: TEST_PASS });
    const r4 = extractCookies(l4).refresh_token.value;
    await ownerQuery("UPDATE users SET role = 'DOCTOR' WHERE id = $1", [u4.id]);
    const ref4 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set('Cookie', [`refresh_token=${r4}`]);
    expect(ref4.status).toBe(200);
    expect(ref4.body.user.role).toBe('DOCTOR');
    const newAccess = extractCookies(ref4).access_token.value;
    const me4 = await request(app).get('/api/v1/auth/me').set('Cookie', [`access_token=${newAccess}`]);
    expect(me4.status).toBe(200);
    expect(me4.body.user.role).toBe('DOCTOR');
  });

  test('7. logout revokes family, clears cookies, returns 204 even with no or garbage cookie', async () => {
    const { user } = await createTestUser();
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: user.email, password: TEST_PASS });
    const refreshTok = extractCookies(loginRes).refresh_token.value;

    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', ORIGIN)
      .set('Cookie', [`refresh_token=${refreshTok}`]);
    expect(logoutRes.status).toBe(204);

    // Refresh after logout fails
    const refAfter = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set('Cookie', [`refresh_token=${refreshTok}`]);
    expect(refAfter.status).toBe(401);

    // No cookie
    expect((await request(app).post('/api/v1/auth/logout').set('Origin', ORIGIN)).status).toBe(204);

    // Garbage cookie
    expect(
      (
        await request(app)
          .post('/api/v1/auth/logout')
          .set('Origin', ORIGIN)
          .set('Cookie', ['refresh_token=garbage-not-real'])
      ).status
    ).toBe(204);
  });

  test('8. originCheck rejects missing/wrong Origin on POST, allows valid Origin, ignores GET /health', async () => {
    expect((await request(app).post('/api/v1/auth/login').send({})).status).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/auth/login')
          .set('Origin', 'https://evil.example')
          .send({})
      ).status
    ).toBe(403);
    expect((await request(app).get('/api/v1/health')).status).toBe(200);
  });

  test('9. audit rows record AUTH_LOGIN (with actor_id, actor_role, ip) and AUTH_LOGIN_FAILED', async () => {
    const { clinic, user } = await createTestUser();

    await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: user.email, password: 'WrongPassword!' });

    await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: user.email, password: TEST_PASS });

    const rows = (
      await ownerQuery(
        'SELECT action, actor_id, actor_role, ip FROM audit_logs WHERE clinic_id = $1 AND actor_id = $2 ORDER BY id ASC',
        [clinic.id, user.id]
      )
    ).rows;

    const failed = rows.find((r) => r.action === 'AUTH_LOGIN_FAILED');
    const ok = rows.find((r) => r.action === 'AUTH_LOGIN');
    expect(failed).toBeDefined();
    expect(ok).toBeDefined();
    expect(ok.actor_id).toBe(user.id);
    expect(ok.actor_role).toBe(user.role);
    expect(ok.ip).not.toBeNull();
  });

  test('10. buildCookieOptions sets secure=true in production and false otherwise', () => {
    expect(buildCookieOptions({ nodeEnv: 'production', path: '/api/v1' }).secure).toBe(true);
    expect(buildCookieOptions({ nodeEnv: 'development', path: '/api/v1' }).secure).toBe(false);
    expect(buildCookieOptions({ nodeEnv: 'test', path: '/api/v1' }).secure).toBe(false);
  });
});
