import express, { Router, type Request } from 'express';
import { and, asc, desc, eq, gte, ilike, isNull, like, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  CMS_AREAS,
  CMS_CAPABILITIES,
  CMS_ROLES,
  CMS_SINGLETONS,
  CMS_TYPES,
  CMS_TYPE_AREA,
  DEFAULT_SITE_SETTINGS,
  type CmsType,
} from '@eyatra/shared';
import { limiter } from '../core/rate-limit';
import { db, schema } from '../db/client';
import { AppError } from '../core/errors';
import { asyncHandler, parse } from '../core/http';
import { maskValue } from '../core/mask';
import { hashPassword, verifyPassword } from '../modules/auth/auth';
import { listAirports } from '../modules/airports/airports.service';
import {
  CMS_COOKIE,
  canEditEntry,
  clearPermissionCache,
  getPermissionMatrix,
  hasArea,
  hasCap,
  issueCmsSession,
  normaliseMatrix,
  requireCap,
  requireCms,
  signPreviewToken,
} from '../modules/cms/cms-auth';
import {
  cmsAudit,
  createEntry,
  getEntry,
  getSingleton,
  getSiteSettings,
  listEntries,
  listVersions,
  liveState,
  reorderEntries,
  restoreEntry,
  softDeleteEntry,
  toAdminEntry,
  transitionEntry,
  updateEntry,
  userNames,
  type EntryRow,
} from '../modules/cms/cms-entries.service';
import { deleteMedia, listMedia, mediaUsage, replaceMedia, toAdminMedia, uploadMedia } from '../modules/cms/cms-media';
import { bustCmsCache } from '../modules/cms/cms-cache';

const typeSchema = z.enum(CMS_TYPES);
const uuid = z.string().uuid();
const TRANSITIONS = ['submit', 'approve', 'reject', 'publish', 'schedule', 'unpublish', 'archive'] as const;

export function cmsAdminRoutes(): Router {
  const r = Router();
  // Rich-text bodies are larger than the API-wide JSON limit.
  r.use(express.json({ limit: '1mb' }));
  const loginLimiter = limiter(15 * 60_000, 10);

  const me = (req: Request) => req.cms!;
  const entryOut = (req: Request, e: EntryRow, names?: Map<string, string>) => ({ ...toAdminEntry(e, names), canEdit: canEditEntry(me(req), e) });

  // ---------------------------------------------------------------- auth

  r.post(
    '/auth/login',
    loginLimiter,
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(128) }), req.body);
      const [u] = await db().select().from(schema.cmsUsers).where(eq(schema.cmsUsers.email, body.email));
      if (u?.lockedUntil && u.lockedUntil > new Date()) throw new AppError('UNAUTHORIZED', 'Account temporarily locked. Try again later.');
      if (!u || !u.isActive || !(await verifyPassword(body.password, u.passwordHash))) {
        if (u) {
          const failed = u.failedLogins + 1;
          await db()
            .update(schema.cmsUsers)
            .set({ failedLogins: failed, lockedUntil: failed >= 5 ? new Date(Date.now() + 15 * 60_000) : null })
            .where(eq(schema.cmsUsers.id, u.id));
        }
        await cmsAudit(req, 'login_failed', undefined, { email: maskValue(body.email) });
        throw new AppError('UNAUTHORIZED', 'Incorrect email or password');
      }
      await db().update(schema.cmsUsers).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(schema.cmsUsers.id, u.id));
      issueCmsSession(res, req.ctx, { id: u.id, email: u.email, role: u.role as never });
      const policy = (await getPermissionMatrix())[u.role as keyof Awaited<ReturnType<typeof getPermissionMatrix>>];
      req.cms = { sub: u.id, email: u.email, role: u.role as never, kind: 'cms', fullName: u.fullName, policy };
      await cmsAudit(req, 'login');
      res.json({ user: { id: u.id, email: u.email, fullName: u.fullName, role: u.role, policy } });
    }),
  );

  r.post('/auth/logout', (req, res) => {
    res.clearCookie(CMS_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  r.use(requireCms());

  r.get('/auth/me', (req, res) => {
    const a = me(req);
    res.json({ user: { id: a.sub, email: a.email, fullName: a.fullName, role: a.role, policy: a.policy } });
  });

  r.post(
    '/auth/password',
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ currentPassword: z.string().min(1).max(128), newPassword: z.string().min(12, 'Use at least 12 characters').max(128) }), req.body);
      const [u] = await db().select().from(schema.cmsUsers).where(eq(schema.cmsUsers.id, me(req).sub));
      if (!(await verifyPassword(body.currentPassword, u.passwordHash))) throw new AppError('VALIDATION_ERROR', 'Current password is incorrect');
      await db().update(schema.cmsUsers).set({ passwordHash: await hashPassword(body.newPassword), updatedAt: new Date() }).where(eq(schema.cmsUsers.id, u.id));
      await cmsAudit(req, 'password_change', { type: 'cms_user', id: u.id });
      res.json({ ok: true });
    }),
  );

  // ---------------------------------------------------------------- dashboard

  r.get(
    '/dashboard',
    asyncHandler(async (req, res) => {
      const rows = await listEntries({ limit: 5000 });
      const now = new Date();
      const live = (t: CmsType) => rows.filter((e) => e.type === t && liveState(e, now) === 'live').length;
      const count = (t: CmsType, ...s: string[]) => rows.filter((e) => e.type === t && s.includes(e.status)).length;
      const names = await userNames();
      const scheduled = rows
        .filter((e) => e.status === 'SCHEDULED' || (e.publishedData && e.startsAt && e.startsAt > now))
        .map((e) => ({ ...entryOut(req, e, names), at: (e.status === 'SCHEDULED' ? e.scheduledAt : e.startsAt)?.toISOString() ?? null, kind: e.status === 'SCHEDULED' ? 'publish' : 'starts' }))
        .sort((a, b) => String(a.at).localeCompare(String(b.at)))
        .slice(0, 10);
      const activity = await db()
        .select()
        .from(schema.auditLogs)
        .where(like(schema.auditLogs.action, 'cms.%'))
        .orderBy(desc(schema.auditLogs.createdAt))
        .limit(12);
      const byStatus = Object.fromEntries(['DRAFT', 'IN_REVIEW', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED'].map((s) => [s, rows.filter((e) => e.status === s).length]));
      const [{ media }] = await db().select({ media: sql<number>`count(*)::int` }).from(schema.cmsMedia).where(isNull(schema.cmsMedia.deletedAt));
      res.json({
        totals: {
          publishedPages: rows.filter((e) => e.type === 'page' && e.publishedData).length,
          draftPages: count('page', 'DRAFT', 'IN_REVIEW', 'APPROVED'),
          activeBanners: live('banner'),
          publishedDestinations: live('destination'),
          activePromotions: live('promotion'),
          publishedArticles: live('article'),
          inReview: byStatus.IN_REVIEW,
          scheduled: byStatus.SCHEDULED,
          media,
        },
        byStatus,
        recent: [...rows]
          .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
          .slice(0, 8)
          .map((e) => entryOut(req, e, names)),
        awaitingReview: rows.filter((e) => e.status === 'IN_REVIEW' || e.status === 'APPROVED').slice(0, 8).map((e) => entryOut(req, e, names)),
        scheduled,
        activity: activity.map(activityOut),
      });
    }),
  );

  // ---------------------------------------------------------------- entries

  r.get(
    '/entries',
    asyncHandler(async (req, res) => {
      const q = parse(z.object({ type: typeSchema.optional(), status: z.string().max(80).optional(), q: z.string().max(80).optional(), mine: z.enum(['1']).optional() }), req.query);
      const rows = await listEntries({ type: q.type, status: q.status, search: q.q, mine: q.mine ? me(req).sub : undefined });
      const names = await userNames();
      res.json({ entries: rows.map((e) => entryOut(req, e, names)) });
    }),
  );

  r.post(
    '/entries',
    asyncHandler(async (req, res) => {
      const type = parse(typeSchema, req.body?.type);
      const e = await createEntry(req, type, req.body);
      res.status(201).json({ entry: entryOut(req, e, await userNames()) });
    }),
  );

  r.post(
    '/entries/reorder',
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ type: typeSchema, ids: z.array(uuid).min(1).max(500) }), req.body);
      await reorderEntries(req, body.type, body.ids);
      res.json({ ok: true });
    }),
  );

  /** Singletons (homepage layout, navigation, footer) — fetched by type. */
  r.get(
    '/singletons/:type',
    asyncHandler(async (req, res) => {
      const type = parse(typeSchema, req.params.type);
      if (!CMS_SINGLETONS.includes(type)) throw new AppError('VALIDATION_ERROR', 'Not a singleton type');
      const e = await getSingleton(type);
      if (!e) throw new AppError('NOT_FOUND', 'Not set up yet');
      res.json({ entry: entryOut(req, e, await userNames()) });
    }),
  );

  r.get(
    '/entries/:id',
    asyncHandler(async (req, res) => {
      const e = await getEntry(parse(uuid, req.params.id));
      res.json({ entry: entryOut(req, e, await userNames()) });
    }),
  );

  r.patch(
    '/entries/:id',
    asyncHandler(async (req, res) => {
      const e = await updateEntry(req, parse(uuid, req.params.id), req.body ?? {});
      res.json({ entry: entryOut(req, e, await userNames()) });
    }),
  );

  r.delete(
    '/entries/:id',
    asyncHandler(async (req, res) => {
      await softDeleteEntry(req, parse(uuid, req.params.id));
      res.json({ ok: true });
    }),
  );

  r.get(
    '/entries/:id/versions',
    asyncHandler(async (req, res) => {
      const id = parse(uuid, req.params.id);
      await getEntry(id);
      const names = await userNames();
      const rows = await listVersions(id);
      res.json({ versions: rows.map((v) => ({ ...v, actorName: v.actorId ? names.get(v.actorId) ?? null : 'System' })) });
    }),
  );

  r.post(
    '/entries/:id/restore',
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ versionId: uuid.optional() }), req.body ?? {});
      const e = await restoreEntry(req, parse(uuid, req.params.id), body.versionId);
      res.json({ entry: entryOut(req, e, await userNames()) });
    }),
  );

  r.post(
    '/entries/:id/:action',
    asyncHandler(async (req, res) => {
      const action = parse(z.enum(TRANSITIONS), req.params.action);
      const body = parse(z.object({ note: z.string().max(1000).optional(), scheduledAt: z.string().datetime({ offset: true }).optional() }), req.body ?? {});
      const e = await transitionEntry(req, parse(uuid, req.params.id), action, body);
      res.json({ entry: entryOut(req, e, await userNames()) });
    }),
  );

  // ---------------------------------------------------------------- SEO overview

  r.get(
    '/seo',
    asyncHandler(async (req, res) => {
      const rows = (await listEntries({ limit: 2000 })).filter((e) => ['page', 'article', 'homepage'].includes(e.type) && e.status !== 'ARCHIVED');
      const names = await userNames();
      res.json({
        items: rows.map((e) => {
          const seo = ((e.data as Record<string, any>).seo ?? {}) as Record<string, any>;
          const issues: string[] = [];
          if (!seo.title) issues.push('No SEO title');
          else if (seo.title.length > 60) issues.push('Title over 60 characters');
          if (!seo.description) issues.push('No meta description');
          else if (seo.description.length < 70) issues.push('Description is short');
          if (!seo.ogImageId && !(e.data as Record<string, any>).imageId) issues.push('No social image');
          if (seo.robotsIndex === false) issues.push('Hidden from search engines');
          return { ...entryOut(req, e, names), seo, issues, canEditSeo: hasArea(me(req), 'seo') || canEditEntry(me(req), e) };
        }),
      });
    }),
  );

  r.patch(
    '/seo/:id',
    asyncHandler(async (req, res) => {
      const id = parse(uuid, req.params.id);
      const e = await getEntry(id);
      if (!['page', 'article', 'homepage'].includes(e.type)) throw new AppError('VALIDATION_ERROR', 'SEO applies to pages, articles and the homepage');
      const a = me(req);
      if (!hasArea(a, 'seo') && !canEditEntry(a, e)) throw new AppError('FORBIDDEN', 'You do not have permission to edit SEO');
      const seo = req.body?.seo;
      const slug = e.type === 'homepage' ? undefined : req.body?.slug;
      // SEO editors may change only SEO fields (and the URL slug) — never the content itself.
      const saved = await updateEntry(req, id, { data: { ...(e.data as object), seo }, ...(slug !== undefined ? { slug } : {}), version: req.body?.version }, { seoOnly: !canEditEntry(a, e) });
      res.json({ entry: entryOut(req, saved, await userNames()) });
    }),
  );

  // ---------------------------------------------------------------- airports (for pickers)

  r.get(
    '/airports',
    asyncHandler(async (req, res) => {
      res.json({ airports: await listAirports(req.ctx) });
    }),
  );

  // ---------------------------------------------------------------- media

  const mediaGuard = requireCap('media');
  const raw = express.raw({ type: () => true, limit: '50mb' });
  const fileName = (req: Request) => {
    const h = req.get('x-file-name');
    try {
      return h ? decodeURIComponent(h) : 'upload';
    } catch {
      return 'upload';
    }
  };

  r.get(
    '/media',
    asyncHandler(async (req, res) => {
      const q = parse(
        z.object({ q: z.string().max(80).optional(), folder: z.string().max(40).optional(), type: z.string().max(40).optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(40) }),
        req.query,
      );
      const { total, rows } = await listMedia({ search: q.q, folder: q.folder, type: q.type, page: q.page, pageSize: q.pageSize });
      res.json({ total, page: q.page, pageSize: q.pageSize, media: rows.map((m) => toAdminMedia(m)) });
    }),
  );

  r.post(
    '/media',
    mediaGuard,
    limiter(60_000, 60),
    raw,
    asyncHandler(async (req, res) => {
      if (!Buffer.isBuffer(req.body)) throw new AppError('VALIDATION_ERROR', 'Send the image bytes as the request body');
      const m = await uploadMedia({ bytes: req.body, fileName: fileName(req), alt: String(req.query.alt ?? ''), folder: String(req.query.folder ?? 'general'), userId: me(req).sub });
      await cmsAudit(req, 'media.upload', { type: 'cms_media', id: m.id }, { name: m.originalName, size: m.size });
      res.status(201).json({ media: toAdminMedia(m, 0) });
    }),
  );

  r.get(
    '/media/:id',
    asyncHandler(async (req, res) => {
      const id = parse(uuid, req.params.id);
      const [m] = await db().select().from(schema.cmsMedia).where(and(eq(schema.cmsMedia.id, id), isNull(schema.cmsMedia.deletedAt)));
      if (!m) throw new AppError('NOT_FOUND', 'Media not found');
      res.json({ media: toAdminMedia(m, await mediaUsage(id)) });
    }),
  );

  r.patch(
    '/media/:id',
    mediaGuard,
    asyncHandler(async (req, res) => {
      const id = parse(uuid, req.params.id);
      const body = parse(z.object({ alt: z.string().trim().max(300).optional(), originalName: z.string().trim().min(1).max(200).optional(), folder: z.enum(['general', 'banners', 'destinations', 'articles', 'logos']).optional() }), req.body);
      const [m] = await db().update(schema.cmsMedia).set({ ...body, updatedAt: new Date() }).where(and(eq(schema.cmsMedia.id, id), isNull(schema.cmsMedia.deletedAt))).returning();
      if (!m) throw new AppError('NOT_FOUND', 'Media not found');
      bustCmsCache(); // alt text is part of public output
      await cmsAudit(req, 'media.update', { type: 'cms_media', id }, body);
      res.json({ media: toAdminMedia(m, await mediaUsage(id)) });
    }),
  );

  r.post(
    '/media/:id/replace',
    mediaGuard,
    raw,
    asyncHandler(async (req, res) => {
      const id = parse(uuid, req.params.id);
      if (!Buffer.isBuffer(req.body)) throw new AppError('VALIDATION_ERROR', 'Send the image bytes as the request body');
      const m = await replaceMedia(id, req.body, fileName(req));
      bustCmsCache();
      await cmsAudit(req, 'media.replace', { type: 'cms_media', id }, { name: m.originalName });
      res.json({ media: toAdminMedia(m, await mediaUsage(id)) });
    }),
  );

  r.delete(
    '/media/:id',
    mediaGuard,
    asyncHandler(async (req, res) => {
      const id = parse(uuid, req.params.id);
      await deleteMedia(id);
      await cmsAudit(req, 'media.delete', { type: 'cms_media', id });
      res.json({ ok: true });
    }),
  );

  // ---------------------------------------------------------------- preview

  r.post(
    '/preview/token',
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ path: z.string().max(300).regex(/^\/[^\s]*$/).default('/') }), req.body ?? {});
      const settings = await getSiteSettings();
      const token = signPreviewToken(req.ctx, me(req).sub);
      const base = (settings.customerSiteUrl || req.ctx.env.PUBLIC_WEB_URL).replace(/\/$/, '');
      await cmsAudit(req, 'preview.start', undefined, { path: body.path });
      res.json({ token, url: `${base}/cms-preview?token=${encodeURIComponent(token)}&next=${encodeURIComponent(body.path)}`, expiresInMinutes: 30 });
    }),
  );

  // ---------------------------------------------------------------- users & permissions

  r.get(
    '/users/directory',
    asyncHandler(async (req, res) => {
      const rows = await db().select({ id: schema.cmsUsers.id, fullName: schema.cmsUsers.fullName, role: schema.cmsUsers.role }).from(schema.cmsUsers).where(eq(schema.cmsUsers.isActive, true)).orderBy(asc(schema.cmsUsers.fullName));
      res.json({ users: rows });
    }),
  );

  r.get(
    '/users',
    requireCap('users'),
    asyncHandler(async (req, res) => {
      const rows = await db()
        .select({ id: schema.cmsUsers.id, email: schema.cmsUsers.email, fullName: schema.cmsUsers.fullName, role: schema.cmsUsers.role, isActive: schema.cmsUsers.isActive, lastLoginAt: schema.cmsUsers.lastLoginAt, createdAt: schema.cmsUsers.createdAt, lockedUntil: schema.cmsUsers.lockedUntil })
        .from(schema.cmsUsers)
        .orderBy(asc(schema.cmsUsers.fullName));
      res.json({ users: rows });
    }),
  );

  r.post(
    '/users',
    requireCap('users'),
    asyncHandler(async (req, res) => {
      const body = parse(
        z.object({ email: z.string().trim().toLowerCase().email(), fullName: z.string().trim().min(2).max(120), role: z.enum(CMS_ROLES), password: z.string().min(12, 'Use at least 12 characters').max(128) }),
        req.body,
      );
      if (body.role === 'SUPER_ADMIN' && me(req).role !== 'SUPER_ADMIN') throw new AppError('FORBIDDEN', 'Only a Super Admin can create Super Admins');
      const [exists] = await db().select({ id: schema.cmsUsers.id }).from(schema.cmsUsers).where(eq(schema.cmsUsers.email, body.email));
      if (exists) throw new AppError('CONFLICT', 'A CMS user with this email already exists');
      const [u] = await db()
        .insert(schema.cmsUsers)
        .values({ email: body.email, fullName: body.fullName, role: body.role, passwordHash: await hashPassword(body.password) })
        .returning({ id: schema.cmsUsers.id });
      await cmsAudit(req, 'user.create', { type: 'cms_user', id: u.id }, { role: body.role, email: maskValue(body.email) });
      res.status(201).json({ id: u.id });
    }),
  );

  r.patch(
    '/users/:id',
    requireCap('users'),
    asyncHandler(async (req, res) => {
      const id = parse(uuid, req.params.id);
      const body = parse(
        z.object({ role: z.enum(CMS_ROLES).optional(), isActive: z.boolean().optional(), fullName: z.string().trim().min(2).max(120).optional(), password: z.string().min(12, 'Use at least 12 characters').max(128).optional(), unlock: z.boolean().optional() }),
        req.body,
      );
      if (id === me(req).sub && (body.role || body.isActive === false)) throw new AppError('CONFLICT', 'You cannot change your own role or disable yourself');
      const [target] = await db().select().from(schema.cmsUsers).where(eq(schema.cmsUsers.id, id));
      if (!target) throw new AppError('NOT_FOUND', 'User not found');
      if ((target.role === 'SUPER_ADMIN' || body.role === 'SUPER_ADMIN') && me(req).role !== 'SUPER_ADMIN') throw new AppError('FORBIDDEN', 'Only a Super Admin can change Super Admins');
      await db()
        .update(schema.cmsUsers)
        .set({
          ...(body.role ? { role: body.role } : {}),
          ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
          ...(body.fullName ? { fullName: body.fullName } : {}),
          ...(body.password ? { passwordHash: await hashPassword(body.password) } : {}),
          ...(body.unlock || body.password ? { failedLogins: 0, lockedUntil: null } : {}),
          updatedAt: new Date(),
        })
        .where(eq(schema.cmsUsers.id, id));
      const { password, ...meta } = body;
      await cmsAudit(req, 'user.update', { type: 'cms_user', id }, { ...meta, passwordReset: !!password });
      res.json({ ok: true });
    }),
  );

  r.get(
    '/permissions',
    asyncHandler(async (req, res) => {
      res.json({ matrix: await getPermissionMatrix(), areas: CMS_AREAS, capabilities: CMS_CAPABILITIES, roles: CMS_ROLES, typeAreas: CMS_TYPE_AREA });
    }),
  );

  r.patch(
    '/permissions',
    requireCap('users'),
    asyncHandler(async (req, res) => {
      const policy = z.object({ areas: z.array(z.enum(CMS_AREAS)), capabilities: z.array(z.enum(CMS_CAPABILITIES)), ownOnly: z.boolean() });
      const body = parse(z.object({ matrix: z.object(Object.fromEntries(CMS_ROLES.map((r2) => [r2, policy])) as Record<(typeof CMS_ROLES)[number], typeof policy>) }), req.body);
      const matrix = normaliseMatrix(body.matrix);
      await db()
        .insert(schema.cmsSettings)
        .values({ key: 'permissions', value: matrix, updatedBy: me(req).sub })
        .onConflictDoUpdate({ target: schema.cmsSettings.key, set: { value: matrix, updatedBy: me(req).sub, updatedAt: new Date() } });
      clearPermissionCache();
      await cmsAudit(req, 'permissions.update', { type: 'cms_settings', id: 'permissions' }, { matrix });
      res.json({ matrix });
    }),
  );

  // ---------------------------------------------------------------- settings

  r.get(
    '/settings',
    asyncHandler(async (req, res) => {
      res.json({ settings: await getSiteSettings() });
    }),
  );

  r.patch(
    '/settings',
    requireCap('settings'),
    asyncHandler(async (req, res) => {
      const body = parse(
        z.object({
          siteName: z.string().trim().min(1).max(60).optional(),
          titleTemplate: z.string().trim().max(80).refine((v) => v.includes('%s'), 'Must contain %s where the page title goes').optional(),
          defaultDescription: z.string().trim().max(170).optional(),
          defaultOgImageId: uuid.nullable().optional(),
          requireApproval: z.boolean().optional(),
          customerSiteUrl: z.string().trim().url().optional(),
        }),
        req.body,
      );
      const value = { ...DEFAULT_SITE_SETTINGS, ...(await getSiteSettings()), ...body };
      await db()
        .insert(schema.cmsSettings)
        .values({ key: 'general', value, updatedBy: me(req).sub })
        .onConflictDoUpdate({ target: schema.cmsSettings.key, set: { value, updatedBy: me(req).sub, updatedAt: new Date() } });
      bustCmsCache();
      await cmsAudit(req, 'settings.update', { type: 'cms_settings', id: 'general' }, body);
      res.json({ settings: value });
    }),
  );

  // ---------------------------------------------------------------- activity

  r.get(
    '/activity',
    asyncHandler(async (req, res) => {
      const q = parse(
        z.object({ entityId: z.string().max(60).optional(), actorId: uuid.optional(), action: z.string().max(60).optional(), q: z.string().max(80).optional(), days: z.coerce.number().int().min(1).max(365).default(30), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(50) }),
        req.query,
      );
      // Anyone may see the history of one item; the full log needs the activity capability.
      if (!q.entityId && !hasCap(me(req), 'activity')) throw new AppError('FORBIDDEN', 'You do not have permission to view activity logs');
      const where: SQL[] = [like(schema.auditLogs.action, 'cms.%'), gte(schema.auditLogs.createdAt, new Date(Date.now() - q.days * 86400_000))];
      if (q.entityId) where.push(eq(schema.auditLogs.entityId, q.entityId));
      if (q.actorId) where.push(eq(schema.auditLogs.actorId, q.actorId));
      if (q.action) where.push(like(schema.auditLogs.action, `cms.${q.action}%`));
      if (q.q) where.push(or(ilike(sql`${schema.auditLogs.metadata}::text`, `%${q.q}%`), ilike(schema.auditLogs.action, `%${q.q}%`))!);
      const cond = and(...where);
      const [{ total }] = await db().select({ total: sql<number>`count(*)::int` }).from(schema.auditLogs).where(cond);
      const rows = await db().select().from(schema.auditLogs).where(cond).orderBy(desc(schema.auditLogs.createdAt)).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
      res.json({ total, page: q.page, pageSize: q.pageSize, activity: rows.map(activityOut) });
    }),
  );

  return r;
}

function activityOut(a: typeof schema.auditLogs.$inferSelect) {
  const meta = (a.metadata ?? {}) as Record<string, unknown>;
  return { id: a.id, action: a.action.replace(/^cms\./, ''), actorType: a.actorType, actorId: a.actorId, actorName: (meta.actorName as string) ?? null, entityType: a.entityType, entityId: a.entityId, metadata: meta, createdAt: a.createdAt };
}

