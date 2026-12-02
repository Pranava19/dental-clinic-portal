import request from 'supertest';
import { app } from '../../src/app.js';
import { closePool } from '../../src/db/pool.js';

afterAll(async () => {
  await closePool();
});

describe('Health & Error middleware', () => {
  test('GET /api/v1/health returns 200 { status: "ok" } and X-Request-Id', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
  });

  test('unknown route returns 404 in standard error shape with X-Request-Id', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
      },
    });
    expect(res.headers['x-request-id']).toBeTruthy();
  });
});
