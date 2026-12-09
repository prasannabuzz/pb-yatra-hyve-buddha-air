import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { z, ZodError } from 'zod';
import { db, schema } from '../db/client';
import { AppError, isAppError } from './errors';
import { logger } from './logger';

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

export function parse<T extends z.ZodTypeAny>(schemaDef: T, data: unknown): z.infer<T> {
  const r = schemaDef.safeParse(data);
  if (!r.success) {
    const issues = r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    throw new AppError('VALIDATION_ERROR', issues[0] ? `${issues[0].path ? issues[0].path + ': ' : ''}${issues[0].message}` : 'Invalid input', { issues });
  }
  return r.data;
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (isAppError(err)) {
    if (err.status >= 500) logger.warn({ code: err.code, msg: err.message, path: req.path }, 'Request failed');
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  }
  if (err instanceof ZodError) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid input', details: err.issues } });
  }
  if ((err as { type?: string })?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Malformed JSON' } });
  }
  logger.error({ err, path: req.path }, 'Unhandled error');
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' } });
}

/** CSRF defence: state-changing requests must carry the custom header (cannot be sent cross-site without CORS preflight). */
export function requireAppHeader(exempt: RegExp[] = []): RequestHandler {
  return (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (exempt.some((r) => r.test(req.path))) return next();
    if (req.get('x-requested-with') !== 'eyatra') return next(new AppError('FORBIDDEN', 'Missing request header'));
    next();
  };
}

export async function audit(
  req: Request,
  action: string,
  entity?: { type: string; id: string },
  metadata?: Record<string, unknown>,
) {
  try {
    await db()
      .insert(schema.auditLogs)
      .values({
        actorType: req.admin ? 'admin' : req.customer ? 'customer' : 'anonymous',
        actorId: req.admin?.sub ?? req.customer?.sub ?? null,
        action,
        entityType: entity?.type ?? null,
        entityId: entity?.id ?? null,
        metadata: metadata ?? null,
        ip: req.ip ?? null,
      });
  } catch (e) {
    logger.error({ err: e }, 'Audit write failed');
  }
}
