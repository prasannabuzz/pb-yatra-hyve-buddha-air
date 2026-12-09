import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import type { AdminRole } from '@eyatra/shared';
import type { AppContext } from '../../context';
import { db, schema } from '../../db/client';
import { AppError } from '../../core/errors';

export const CUSTOMER_COOKIE = 'ey_session';
export const ADMIN_COOKIE = 'ey_admin';
export const BOOKING_ACCESS_COOKIE = 'ey_bookings';

export interface CustomerClaims {
  sub: string;
  email: string;
  kind: 'customer';
}
export interface AdminClaims {
  sub: string;
  email: string;
  role: AdminRole;
  kind: 'admin';
}

declare module 'express-serve-static-core' {
  interface Request {
    customer?: CustomerClaims;
    admin?: AdminClaims;
    ctx: AppContext;
  }
}

export const hashPassword = (p: string) => bcrypt.hash(p, 12);
export const verifyPassword = (p: string, h: string) => bcrypt.compare(p, h);

function cookieOpts(ctx: AppContext, maxAgeMs: number, sameSite: 'lax' | 'strict') {
  return { httpOnly: true, secure: ctx.env.COOKIE_SECURE, sameSite, maxAge: maxAgeMs, path: '/' } as const;
}

export function issueCustomerSession(res: Response, ctx: AppContext, user: { id: string; email: string }) {
  const token = jwt.sign({ sub: user.id, email: user.email, kind: 'customer' } satisfies CustomerClaims, ctx.env.JWT_SECRET, { expiresIn: '7d' });
  res.cookie(CUSTOMER_COOKIE, token, cookieOpts(ctx, 7 * 24 * 3600_000, 'lax'));
}

export function issueAdminSession(res: Response, ctx: AppContext, a: { id: string; email: string; role: AdminRole }) {
  const token = jwt.sign({ sub: a.id, email: a.email, role: a.role, kind: 'admin' } satisfies AdminClaims, ctx.env.ADMIN_JWT_SECRET, { expiresIn: '8h' });
  res.cookie(ADMIN_COOKIE, token, cookieOpts(ctx, 8 * 3600_000, 'strict'));
}

/** Guest access to specific bookings (after creating one, or reference+email lookup). */
export function grantBookingAccess(req: Request, res: Response, reference: string) {
  const refs = new Set(readBookingAccess(req));
  refs.add(reference);
  const list = [...refs].slice(-20);
  const token = jwt.sign({ refs: list, kind: 'booking-access' }, req.ctx.env.JWT_SECRET, { expiresIn: '30d' });
  res.cookie(BOOKING_ACCESS_COOKIE, token, cookieOpts(req.ctx, 30 * 24 * 3600_000, 'lax'));
}

export function readBookingAccess(req: Request): string[] {
  const t = req.cookies?.[BOOKING_ACCESS_COOKIE];
  if (!t) return [];
  try {
    const c = jwt.verify(t, req.ctx.env.JWT_SECRET) as { refs?: string[]; kind?: string };
    return c.kind === 'booking-access' && Array.isArray(c.refs) ? c.refs : [];
  } catch {
    return [];
  }
}

export function optionalCustomer(req: Request, _res: Response, next: NextFunction) {
  const t = req.cookies?.[CUSTOMER_COOKIE];
  if (t) {
    try {
      const c = jwt.verify(t, req.ctx.env.JWT_SECRET) as CustomerClaims;
      if (c.kind === 'customer') req.customer = c;
    } catch {
      /* expired / invalid → anonymous */
    }
  }
  next();
}

export function requireCustomer(req: Request, _res: Response, next: NextFunction) {
  if (!req.customer) return next(new AppError('UNAUTHORIZED', 'Please sign in'));
  next();
}

export function requireAdmin(...roles: AdminRole[]) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const t = req.cookies?.[ADMIN_COOKIE];
    if (!t) return next(new AppError('UNAUTHORIZED', 'Admin sign-in required'));
    let c: AdminClaims;
    try {
      c = jwt.verify(t, req.ctx.env.ADMIN_JWT_SECRET) as AdminClaims;
    } catch {
      return next(new AppError('UNAUTHORIZED', 'Session expired'));
    }
    if (c.kind !== 'admin') return next(new AppError('UNAUTHORIZED', 'Admin sign-in required'));
    // Re-check the account is still active and the role unchanged.
    const [a] = await db().select().from(schema.adminUsers).where(eq(schema.adminUsers.id, c.sub));
    if (!a || !a.isActive) return next(new AppError('UNAUTHORIZED', 'Account disabled'));
    c.role = a.role as AdminRole;
    if (roles.length && c.role !== 'SUPER_ADMIN' && !roles.includes(c.role)) {
      return next(new AppError('FORBIDDEN', 'You do not have permission for this action'));
    }
    req.admin = c;
    next();
  };
}
