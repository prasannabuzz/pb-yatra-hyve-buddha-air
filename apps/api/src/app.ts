import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { limiter } from './core/rate-limit';
import type { AppContext } from './context';
import { AppError } from './core/errors';
import { errorHandler, requireAppHeader } from './core/http';
import { logger } from './core/logger';
import { optionalCustomer } from './modules/auth/auth';
import { adminRoutes } from './routes/admin.routes';
import { publicRoutes } from './routes/public.routes';
import { cmsAdminRoutes } from './routes/cms.routes';
import { cmsPublicRoutes } from './routes/cms-public.routes';

export function createApp(ctx: AppContext) {
  const app = express();
  app.disable('x-powered-by');
  if (ctx.env.TRUST_PROXY) app.set('trust proxy', 1);

  app.use(helmet());
  const origins = new Set([ctx.env.PUBLIC_WEB_URL, ctx.env.PUBLIC_ADMIN_URL, ctx.env.PUBLIC_CMS_URL, ...ctx.env.CORS_ORIGINS]);
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || origins.has(origin)),
      credentials: true,
      allowedHeaders: ['Content-Type', 'X-Requested-With', 'Idempotency-Key', 'X-File-Name'],
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    }),
  );
  if (ctx.env.NODE_ENV !== 'test') {
    app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === '/api/health' } }));
  }
  // The CMS management API parses its own (larger) bodies: rich text and image uploads.
  // Provider webhooks are signed over the exact bytes sent, so they keep the raw body.
  app.use('/api/payments/webhook', express.raw({ type: '*/*', limit: '200kb' }));
  const json = express.json({ limit: '100kb' });
  app.use((req, res, next) => (req.path.startsWith('/api/cms/admin') ? next() : json(req, res, next)));
  app.use(express.urlencoded({ extended: false, limit: '10kb' }));
  app.use(cookieParser());
  app.use((req, _res, next) => {
    req.ctx = ctx;
    next();
  });
  app.use('/api', limiter(60_000, 300));
  app.use('/api', requireAppHeader([/^\/payments\/dev\//, /^\/payments\/webhook\//]));
  app.use('/api', optionalCustomer);
  app.use('/api/admin', adminRoutes());
  app.use('/api/cms/admin', cmsAdminRoutes());
  app.use('/api/cms', cmsPublicRoutes());
  app.use('/api', publicRoutes());
  app.use('/api', (_req, _res, next) => next(new AppError('NOT_FOUND', 'Not found')));
  app.use(errorHandler);
  return app;
}
