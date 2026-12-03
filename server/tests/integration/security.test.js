import request from 'supertest';
import { app } from '../../src/app.js';
import { closePool } from '../../src/db/pool.js';
import { closeOwnerPool } from '../helpers/db.js';

const ORIGIN = 'http://localhost:5173';

afterEach(() => {
  delete process.env.ENABLE_RATE_LIMIT_IN_TEST;
});

afterAll(async () => {
  await closePool();
  await closeOwnerPool();
});

describe('Security Hardening: Headers & Rate Limiting', () => {
  test('GET /api/v1/health sets strict CSP, nosniff, Referrer-Policy, and omits X-Powered-By', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['permissions-policy']).toBe('camera=(), microphone=(), geolocation=()');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  test('loginLimiter returns 429 RATE_LIMITED on the 11th rapid login attempt when enabled', async () => {
    process.env.ENABLE_RATE_LIMIT_IN_TEST = 'true';

    for (let i = 0; i < 10; i++) {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .set('Origin', ORIGIN)
        .send({ email: `ratelimit-${i}@example.test`, password: 'WrongPassword!123' });
      expect(res.status).toBe(401);
    }

    const eleventh = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: 'ratelimit-11@example.test', password: 'WrongPassword!123' });

    expect(eleventh.status).toBe(429);
    expect(eleventh.body.error.code).toBe('RATE_LIMITED');
  });
});
