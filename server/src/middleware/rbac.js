import { forbidden, unauthorized } from '../utils/errors.js';

export function requireRole(...roles) {
  const allowed = new Set(roles);
  return (req, _res, next) => {
    if (!req.auth) {
      return next(unauthorized('Unauthorized'));
    }
    if (!allowed.has(req.auth.role)) {
      return next(forbidden('Insufficient permissions'));
    }
    return next();
  };
}

export function tenantCtx(req) {
  if (!req.auth) {
    throw unauthorized('Unauthorized');
  }
  return { clinicId: req.auth.clinicId, role: req.auth.role };
}
