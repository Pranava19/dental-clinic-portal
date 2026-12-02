import { badRequest } from '../utils/errors.js';

export function validate(zodSchema) {
  return (req, _res, next) => {
    const parsed = zodSchema.safeParse(req.body);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      return next(badRequest('Validation failed', details));
    }
    req.body = parsed.data;
    return next();
  };
}
