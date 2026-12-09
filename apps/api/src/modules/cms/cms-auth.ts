import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import {
  CMS_AREAS,
  CMS_CAPABILITIES,
  CMS_ROLES,
  CMS_TYPE_AREA,
  DEFAULT_CMS_PERMISSIONS,
  type CmsArea,
  type CmsCapability,
  type CmsPermissionMatrix,
  type CmsRole,
  type CmsRolePolicy,
  type CmsType,
} from '@eyatra/shared';
import type { AppContext } from '../../context';
import { db, schema } from '../../db/client';
import { AppError } from '../../core/errors';
import { logger } from '../../core/logger';

export const CMS_COOKIE = 'ey_cms';
export const CMS_PREVIEW_COOKIE = 'ey_cms_preview';

export interface CmsClaims {
  sub: string;
  email: string;
  role: CmsRole;
  kind: 'cms';
}

export interface CmsActor extends CmsClaims {
  fullName: string;
  policy: CmsRolePolicy;
}

declare module 'express-serve-static-core' {
  interface Request {
    cms?: CmsActor;
  }
}

export function issueCmsSession(res: Response, ctx: AppContext, u: { id: string; email: string; role: CmsRole }) {
  const token = jwt.sign({ sub: u.id, email: u.email, role: u.role, kind: 'cms' } satisfies CmsClaims, ctx.env.CMS_JWT_SECRET, { expiresIn: '8h' });
  res.cookie(CMS_COOKIE, token, { httpOnly: true, secure: ctx.env.COOKIE_SECURE, sameSite: 'strict', maxAge: 8 * 3600_000, path: '/' });
}

// ------------------------------------------------------------------ permission matrix

let matrixCache: { value: CmsPermissionMatrix; at: number } | null = null;

/** Normalise a stored matrix: unknown keys dropped, missing roles get defaults, Super Admin always full. */
export function normaliseMatrix(raw: unknown): CmsPermissionMatrix {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, Partial<CmsRolePolicy>>;
  const out = {} as CmsPermissionMatrix;
  for (const role of CMS_ROLES) {
    const p = src[role] ?? DEFAULT_CMS_PERMISSIONS[role];
    out[role] = {
      areas: (p.areas ?? []).filter((a): a is CmsArea => (CMS_AREAS as readonly string[]).includes(a)),
      capabilities: (p.capabilities ?? []).filter((c): c is CmsCapability => (CMS_CAPABILITIES as readonly string[]).includes(c)),
      ownOnly: !!p.ownOnly,
    };
  }
  out.SUPER_ADMIN = { areas: [...CMS_AREAS], capabilities: [...CMS_CAPABILITIES], ownOnly: false };
  return out;
}

export async function getPermissionMatrix(): Promise<CmsPermissionMatrix> {
  if (matrixCache && Date.now() - matrixCache.at < 5_000) return matrixCache.value;
  const [row] = await db().select().from(schema.cmsSettings).where(eq(schema.cmsSettings.key, 'permissions'));
  const value = normaliseMatrix(row?.value ?? DEFAULT_CMS_PERMISSIONS);
  matrixCache = { value, at: Date.now() };
  return value;
}
export const clearPermissionCache = () => (matrixCache = null);

// ------------------------------------------------------------------ middleware

/** CMS session required. Re-reads the account so disabling a user takes effect immediately. */
export function requireCms() {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const t = req.cookies?.[CMS_COOKIE];
      if (!t) throw new AppError('UNAUTHORIZED', 'CMS sign-in required');
      let c: CmsClaims;
      try {
        c = jwt.verify(t, req.ctx.env.CMS_JWT_SECRET) as CmsClaims;
      } catch {
        throw new AppError('UNAUTHORIZED', 'Session expired');
      }
      if (c.kind !== 'cms') throw new AppError('UNAUTHORIZED', 'CMS sign-in required');
      const [u] = await db().select().from(schema.cmsUsers).where(eq(schema.cmsUsers.id, c.sub));
      if (!u || !u.isActive) throw new AppError('UNAUTHORIZED', 'Account disabled');
      const role = u.role as CmsRole;
      const policy = (await getPermissionMatrix())[role];
      if (!policy) throw new AppError('FORBIDDEN', 'Unknown role');
      req.cms = { sub: u.id, email: u.email, role, kind: 'cms', fullName: u.fullName, policy };
      next();
    } catch (e) {
      next(e);
    }
  };
}

export const hasArea = (a: CmsActor, area: CmsArea) => a.role === 'SUPER_ADMIN' || a.policy.areas.includes(area);
export const hasCap = (a: CmsActor, cap: CmsCapability) => a.role === 'SUPER_ADMIN' || a.policy.capabilities.includes(cap);

export function requireCap(cap: CmsCapability) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.cms || !hasCap(req.cms, cap)) return next(new AppError('FORBIDDEN', 'You do not have permission for this action'));
    next();
  };
}

export function requireArea(area: CmsArea) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.cms || !hasArea(req.cms, area)) return next(new AppError('FORBIDDEN', 'You do not have permission for this section'));
    next();
  };
}

/** May this actor edit this entry? (area permission + own/assigned restriction) */
export function canEditEntry(a: CmsActor, e: { type: string; createdBy: string | null; assignedTo: string | null }): boolean {
  if (!hasArea(a, CMS_TYPE_AREA[e.type as CmsType])) return false;
  if (a.role !== 'SUPER_ADMIN' && a.policy.ownOnly) return e.createdBy === a.sub || e.assignedTo === a.sub;
  return true;
}

export function assertCanEdit(a: CmsActor, e: { type: string; createdBy: string | null; assignedTo: string | null }) {
  if (!canEditEntry(a, e)) throw new AppError('FORBIDDEN', 'You can only edit content in your sections (or assigned to you)');
}

// ------------------------------------------------------------------ preview tokens

export interface PreviewClaims {
  kind: 'cms-preview';
  sub: string;
}

export function signPreviewToken(ctx: AppContext, userId: string): string {
  return jwt.sign({ kind: 'cms-preview', sub: userId } satisfies PreviewClaims, ctx.env.CMS_JWT_SECRET, { expiresIn: '30m', audience: 'eyatra-preview' });
}

export function verifyPreviewToken(ctx: AppContext, token: string | undefined): PreviewClaims | null {
  if (!token) return null;
  try {
    const c = jwt.verify(token, ctx.env.CMS_JWT_SECRET, { audience: 'eyatra-preview' }) as PreviewClaims;
    return c.kind === 'cms-preview' ? c : null;
  } catch {
    return null;
  }
}

/** Preview is active when the request carries a valid preview cookie whose CMS user is still active. */
export async function isPreviewRequest(req: Request): Promise<boolean> {
  const c = verifyPreviewToken(req.ctx, req.cookies?.[CMS_PREVIEW_COOKIE]);
  if (!c) return false;
  try {
    const [u] = await db().select({ isActive: schema.cmsUsers.isActive }).from(schema.cmsUsers).where(eq(schema.cmsUsers.id, c.sub));
    return !!u?.isActive;
  } catch (e) {
    logger.warn({ err: e }, 'Preview check failed');
    return false;
  }
}
