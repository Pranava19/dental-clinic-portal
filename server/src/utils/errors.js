export class AppError extends Error {
  constructor(status, code, message, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message = 'Bad request', details) =>
  new AppError(400, 'VALIDATION_ERROR', message, details);

export const unauthorized = (message = 'Unauthorized', details) =>
  new AppError(401, 'UNAUTHORIZED', message, details);

export const forbidden = (message = 'Forbidden', details) =>
  new AppError(403, 'FORBIDDEN', message, details);

export const notFound = (message = 'Not found', details) =>
  new AppError(404, 'NOT_FOUND', message, details);

export const conflict = (message = 'Conflict', details) =>
  new AppError(409, 'CONFLICT', message, details);

export const idempotencyKeyReused = (message = 'Idempotency-Key reused with different parameters') =>
  new AppError(409, 'IDEMPOTENCY_KEY_REUSED', message);

export const alreadyReversed = (message = 'Payment has already been reversed') =>
  new AppError(409, 'ALREADY_REVERSED', message);

export const uploadNotFound = (message = 'Uploaded object not found in staging') =>
  new AppError(409, 'UPLOAD_NOT_FOUND', message);

export const uploadMismatch = (message = 'Uploaded file failed validation') =>
  new AppError(422, 'UPLOAD_MISMATCH', message);

export const unprocessable = (message = 'Business rule violation', details) =>
  new AppError(422, 'BUSINESS_RULE', message, details);

export function mapPgError(err) {
  const code = err?.code;
  switch (code) {
    case '22P02':
    case '22007':
    case '22003':
      return badRequest('Invalid input format or value');
    case '42501':
      return forbidden('Insufficient permissions');
    case '23505':
      return conflict('Resource already exists');
    case '23503':
      return unprocessable('Referenced record does not exist');
    case '23514':
      return unprocessable(err.message || 'Business rule violation');
    case '23502':
      return unprocessable('Missing required field');
    default:
      return new AppError(500, 'INTERNAL', 'Internal server error');
  }
}
