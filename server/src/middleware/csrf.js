import { env } from '../config/env.js';
import { forbidden } from '../utils/errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function originCheck(req, _res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }
  const origin = req.get('origin');
  if (!origin || !env.ALLOWED_ORIGINS.includes(origin)) {
    return next(forbidden('Origin not allowed'));
  }
  return next();
}
