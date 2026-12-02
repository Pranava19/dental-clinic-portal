import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import express from 'express';
import request from 'supertest';
import { requireAuth } from '../../src/middleware/auth.js';
import { errorHandler } from '../../src/middleware/error.js';
import { requireRole } from '../../src/middleware/rbac.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { closePool } from '../../src/db/pool.js';

const probeApp = express();
probeApp.use(cookieParser());
probeApp.get('/doctor-only', requireAuth, requireRole('DOCTOR'), (_req, res) => {
  res.status(200).json({ ok: true });
});
probeApp.get('/shared', requireAuth, requireRole('DOCTOR', 'ASSISTANT'), (_req, res) => {
  res.status(200).json({ ok: true });
});
probeApp.use(errorHandler);

afterAll(async () => {
  await closePool();
});

describe('RBAC middleware', () => {
  test('no cookie -> 401', async () => {
    const res = await request(probeApp).get('/doctor-only');
    expect(res.status).toBe(401);
  });

  test('ASSISTANT on DOCTOR-only route -> 403', async () => {
    const token = await signAccessToken({
      userId: crypto.randomUUID(),
      clinicId: crypto.randomUUID(),
      role: 'ASSISTANT',
    });
    const res = await request(probeApp)
      .get('/doctor-only')
      .set('Cookie', [`access_token=${token}`]);
    expect(res.status).toBe(403);
  });

  test('DOCTOR on DOCTOR-only route -> 200', async () => {
    const token = await signAccessToken({
      userId: crypto.randomUUID(),
      clinicId: crypto.randomUUID(),
      role: 'DOCTOR',
    });
    const res = await request(probeApp)
      .get('/doctor-only')
      .set('Cookie', [`access_token=${token}`]);
    expect(res.status).toBe(200);
  });

  test('ASSISTANT on shared route -> 200', async () => {
    const token = await signAccessToken({
      userId: crypto.randomUUID(),
      clinicId: crypto.randomUUID(),
      role: 'ASSISTANT',
    });
    const res = await request(probeApp)
      .get('/shared')
      .set('Cookie', [`access_token=${token}`]);
    expect(res.status).toBe(200);
  });
});
