import { ACCESS_COOKIE } from '../modules/auth/cookies.js';
import { verifyAccessToken } from '../modules/auth/tokens.js';
import { unauthorized } from '../utils/errors.js';

export async function requireAuth(req, _res, next) {
  try {
    const token = req.cookies?.[ACCESS_COOKIE];
    if (!token) {
      return next(unauthorized('Unauthorized'));
    }
    req.auth = await verifyAccessToken(token);
    return next();
  } catch (err) {
    return next(err);
  }
}
