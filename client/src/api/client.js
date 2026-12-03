export class ApiError extends Error {
  constructor(status, code, message, details = undefined) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const NO_REFRESH_PATHS = new Set(['/api/v1/auth/login', '/api/v1/auth/refresh', '/api/v1/auth/logout']);

let onUnauthorizedHandler = null;
let refreshPromise = null;

export function setOnUnauthorized(handler) {
  onUnauthorizedHandler = typeof handler === 'function' ? handler : null;
}

export function normalizeApiPath(path) {
  if (path.startsWith('/api/v1')) return path;
  if (path.startsWith('/')) return `/api/v1${path}`;
  return `/api/v1/${path}`;
}

async function parseErrorResponse(res) {
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (payload?.error) {
    return new ApiError(
      res.status,
      payload.error.code || 'API_ERROR',
      payload.error.message || res.statusText || 'Request failed',
      payload.error.details
    );
  }
  return new ApiError(res.status, 'API_ERROR', res.statusText || 'Request failed');
}

async function executeRefresh() {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const res = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) {
        throw await parseErrorResponse(res);
      }
      return true;
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

export async function apiFetch(path, options = {}) {
  const url = normalizeApiPath(path);
  const { skipAuthRefresh = false, headers: customHeaders, body, ...rest } = options;

  const headers = new Headers(customHeaders || {});
  let preparedBody = body;

  if (body !== undefined && body !== null && !(body instanceof FormData) && typeof body !== 'string') {
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    preparedBody = JSON.stringify(body);
  } else if (typeof body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const doFetch = () =>
    fetch(url, {
      ...rest,
      headers,
      body: preparedBody,
      credentials: 'include',
    });

  let res = await doFetch();

  if (res.status === 401 && !skipAuthRefresh && !NO_REFRESH_PATHS.has(url)) {
    try {
      await executeRefresh();
      res = await doFetch();
    } catch (refreshErr) {
      if (onUnauthorizedHandler) {
        onUnauthorizedHandler();
      }
      throw refreshErr;
    }

    if (res.status === 401) {
      if (onUnauthorizedHandler) {
        onUnauthorizedHandler();
      }
      throw await parseErrorResponse(res);
    }
  }

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  if (res.status === 204) {
    return null;
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return res.json();
  }
  return res.text();
}
