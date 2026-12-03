import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ApiError, apiFetch, setOnUnauthorized } from '../api/client.js';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('apiFetch client', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setOnUnauthorized(null);
  });

  test('single-flight 401 refresh deduplicates 3 parallel 401 calls into 1 refresh and retries all 3', async () => {
    let refreshCount = 0;
    const attempts = { '/api/v1/a': 0, '/api/v1/b': 0, '/api/v1/c': 0 };

    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/v1/auth/refresh') {
        refreshCount += 1;
        await new Promise((r) => setTimeout(r, 15));
        return jsonResponse(200, { user: { id: '1' } });
      }
      attempts[url] += 1;
      if (attempts[url] === 1) {
        return jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'Expired' } });
      }
      return jsonResponse(200, { ok: url });
    });
    vi.stubGlobal('fetch', fetchMock);

    const [a, b, c] = await Promise.all([apiFetch('/a'), apiFetch('/b'), apiFetch('/c')]);
    expect(a).toEqual({ ok: '/api/v1/a' });
    expect(b).toEqual({ ok: '/api/v1/b' });
    expect(c).toEqual({ ok: '/api/v1/c' });
    expect(refreshCount).toBe(1);
    expect(attempts['/api/v1/a']).toBe(2);
    expect(attempts['/api/v1/b']).toBe(2);
    expect(attempts['/api/v1/c']).toBe(2);
  });

  test('failed refresh invokes onUnauthorized and throws ApiError', async () => {
    const onUnauth = vi.fn();
    setOnUnauthorized(onUnauth);

    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/v1/auth/refresh') {
        return jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'Session expired' } });
      }
      return jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'Expired' } });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/patients')).rejects.toBeInstanceOf(ApiError);
    expect(onUnauth).toHaveBeenCalledTimes(1);
  });

  test('401 on /auth/login does NOT trigger refresh', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(401, { error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' } })
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      apiFetch('/auth/login', { method: 'POST', body: { email: 'a@b.com', password: 'x' } })
    ).rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/auth/login');
  });
});
