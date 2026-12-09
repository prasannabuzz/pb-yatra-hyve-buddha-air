import type { RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env';

/** Rate limiter honouring RATE_LIMIT_ENABLED (read per request so tests can disable it). */
export function limiter(windowMs: number, limit: number): RequestHandler {
  const rl = rateLimit({ windowMs, limit, standardHeaders: true, legacyHeaders: false, message: { error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment.' } } });
  return (req, res, next) => (env().RATE_LIMIT_ENABLED ? rl(req, res, next) : next());
}
