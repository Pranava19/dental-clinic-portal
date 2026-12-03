import express from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { loginLimiter } from '../../middleware/rateLimit.js';
import { requireRole, tenantCtx } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { REFRESH_COOKIE, clearAuthCookies, setAuthCookies } from './cookies.js';
import { loginSchema } from './schema.js';
import * as authService from './service.js';

export const authRouter = express.Router();

authRouter.post(
  '/login',
  loginLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const result = await authService.login({
      email: req.body.email,
      password: req.body.password,
      ip: req.ip,
    });
    setAuthCookies(res, result);
    res.status(200).json({ user: result.user });
  })
);

authRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const refreshToken = req.cookies?.[REFRESH_COOKIE];
    try {
      const result = await authService.refresh({ refreshToken, ip: req.ip });
      setAuthCookies(res, result);
      res.status(200).json({ user: result.user });
    } catch (err) {
      clearAuthCookies(res);
      throw err;
    }
  })
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const refreshToken = req.cookies?.[REFRESH_COOKIE];
    await authService.logout({ refreshToken, ip: req.ip });
    clearAuthCookies(res);
    res.status(204).end();
  })
);

authRouter.get(
  '/me',
  requireAuth,
  requireRole('DOCTOR', 'ASSISTANT'),
  asyncHandler(async (req, res) => {
    const data = await authService.me(tenantCtx(req), req.auth.userId);
    res.status(200).json(data);
  })
);
