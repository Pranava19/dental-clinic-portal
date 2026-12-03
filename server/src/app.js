import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { originCheck } from './middleware/csrf.js';
import { errorHandler, notFound } from './middleware/error.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { alertsRouter } from './modules/alerts/routes.js';
import { auditRouter } from './modules/audit/routes.js';
import { authRouter } from './modules/auth/routes.js';
import { followUpsRouter, patientFollowUpsRouter } from './modules/followups/routes.js';
import { mediaRouter, patientMediaRouter } from './modules/media/routes.js';
import { patientsRouter } from './modules/patients/routes.js';
import { paymentsRouter, planPaymentsRouter } from './modules/payments/routes.js';
import { patientPlansRouter, plansRouter, planStepsRouter } from './modules/plans/routes.js';
import { patientTeethRouter } from './modules/teeth/routes.js';
import { patientVisitsRouter, visitsRouter } from './modules/visits/routes.js';

export const app = express();

app.disable('x-powered-by');
app.set('trust proxy', env.TRUST_PROXY ? 1 : false);

app.use((req, res, next) => {
  const id = crypto.randomUUID();
  req.id = id;
  res.setHeader('X-Request-Id', id);
  next();
});

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    referrerPolicy: { policy: 'no-referrer' },
  })
);
app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
app.use(originCheck);
app.use('/api/v1', apiLimiter);

app.get('/api/v1/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.use('/api/v1/auth', authRouter);
app.use('/api/v1/patients', patientsRouter);
app.use('/api/v1/patients', patientPlansRouter);
app.use('/api/v1/patients', patientVisitsRouter);
app.use('/api/v1/patients', patientFollowUpsRouter);
app.use('/api/v1/patients', patientTeethRouter);
app.use('/api/v1/patients', patientMediaRouter);
app.use('/api/v1/plans', plansRouter);
app.use('/api/v1/plans', planPaymentsRouter);
app.use('/api/v1/plan-steps', planStepsRouter);
app.use('/api/v1/visits', visitsRouter);
app.use('/api/v1/payments', paymentsRouter);
app.use('/api/v1/follow-ups', followUpsRouter);
app.use('/api/v1/media', mediaRouter);
app.use('/api/v1/alerts', alertsRouter);
app.use('/api/v1/audit-logs', auditRouter);

app.use(notFound);
app.use(errorHandler);
