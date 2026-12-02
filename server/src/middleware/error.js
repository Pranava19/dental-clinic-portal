import { AppError, mapPgError, notFound as notFoundError } from '../utils/errors.js';

export function notFound(_req, _res, next) {
  next(notFoundError('Route not found'));
}

export function errorHandler(err, req, res, _next) {
  let mapped;
  if (err instanceof AppError) {
    mapped = err;
  } else if (err && typeof err.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code)) {
    mapped = mapPgError(err);
  } else {
    mapped = new AppError(500, 'INTERNAL', 'Internal server error');
  }

  console.error('[error]', {
    requestId: req.id,
    status: mapped.status,
    code: mapped.code,
    err,
  });

  const body = {
    error: {
      code: mapped.code,
      message: mapped.message,
      ...(mapped.details !== undefined ? { details: mapped.details } : {}),
    },
  };

  res.status(mapped.status).json(body);
}
