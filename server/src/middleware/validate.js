import { badRequest } from '../utils/errors.js';

export function validate(zodSchema, source = 'body') {
  return (req, _res, next) => {
    const parsed = zodSchema.safeParse(req[source]);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      return next(badRequest('Validation failed', details));
    }
    if (!req.validated) {
      req.validated = {};
    }
    req.validated[source] = parsed.data;
    if (source === 'body') {
      req.body = parsed.data;
    }
    return next();
  };
}
