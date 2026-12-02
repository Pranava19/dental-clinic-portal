import { env } from '../../config/env.js';

export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';

export function buildCookieOptions({ nodeEnv = env.NODE_ENV, path, maxAgeSeconds }) {
  const opts = {
    httpOnly: true,
    sameSite: 'strict',
    secure: nodeEnv === 'production',
    path,
  };
  if (maxAgeSeconds !== undefined) {
    opts.maxAge = Math.max(0, Math.floor(maxAgeSeconds)) * 1000;
  }
  return opts;
}

export function setAuthCookies(res, { accessToken, refreshToken, refreshExpiresAt }) {
  const refreshSeconds = Math.max(
    0,
    Math.floor((new Date(refreshExpiresAt).getTime() - Date.now()) / 1000)
  );

  res.cookie(
    ACCESS_COOKIE,
    accessToken,
    buildCookieOptions({ path: '/api/v1', maxAgeSeconds: env.ACCESS_TOKEN_TTL_SECONDS })
  );
  res.cookie(
    REFRESH_COOKIE,
    refreshToken,
    buildCookieOptions({ path: '/api/v1/auth', maxAgeSeconds: refreshSeconds })
  );
}

export function clearAuthCookies(res) {
  res.clearCookie(ACCESS_COOKIE, buildCookieOptions({ path: '/api/v1' }));
  res.clearCookie(REFRESH_COOKIE, buildCookieOptions({ path: '/api/v1/auth' }));
}
