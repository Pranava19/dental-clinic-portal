import { AppError, mapPgError, notFound as notFoundError } from '../utils/errors.js';

export function notFound(_req, _res, next) {
  next(notFoundError('Route not found'));
}

export function errorHandler(err, req, res, _next) {
  let mapped;
  if (err instanceof AppError) {
    mapped = err;
  } else if (err?.type === 'entity.parse.failed') {
    mapped = new AppError(400, 'VALIDATION_ERROR', 'Invalid JSON body');
  } else if (err?.type === 'entity.too.large') {
    mapped = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large');
  } else if (err && typeof err.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code)) {
    mapped = mapPgError(err);
  } else {
    mapped = new AppError(500, 'INTERNAL', 'Internal server error');
  }

  console.error('[error]', {
    requestId: req.id,
    status: mapped.status,
    code: mapped.code,
    message: err?.message,
    pgCode: err?.code,
    stack: err?.stack,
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
