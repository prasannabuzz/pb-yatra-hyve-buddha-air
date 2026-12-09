import type { Request } from 'express';
import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import {
  CMS_SINGLETONS,
  CMS_SLUG_TYPES,
  DEFAULT_SITE_SETTINGS,
  DISCOUNT_TERMS,
  type CmsSiteSettings,
  type CmsStatus,
  type CmsType,
} from '@eyatra/shared';
import type { AppContext } from '../../context';
import { db, schema, type Tx } from '../../db/client';
import { AppError } from '../../core/errors';
import { logger } from '../../core/logger';
import { parse } from '../../core/http';
import { syncAirports } from '../airports/airports.service';
import { assertCanEdit, hasArea, hasCap, type CmsActor } from './cms-auth';
import { entryMetaSchema, pageSlugSchema, slugSchema, TYPE_SCHEMAS } from './cms-schemas';
import { bustCmsCache } from './cms-cache';

export type EntryRow = typeof schema.cmsEntries.$inferSelect;
type Action = 'CREATE' | 'SAVE' | 'SUBMIT' | 'APPROVE' | 'REJECT' | 'PUBLISH' | 'SCHEDULE' | 'UNPUBLISH' | 'ARCHIVE' | 'RESTORE' | 'DELETE';

// ------------------------------------------------------------------ audit

export async function cmsAudit(req: Request | null, action: string, entity?: { type: string; id: string }, metadata?: Record<string, unknown>) {
  try {
    await db()
      .insert(schema.auditLogs)
      .values({
        actorType: req?.cms ? 'cms' : 'system',
        actorId: req?.cms?.sub ?? null,
        action: `cms.${action}`,
        entityType: entity?.type ?? null,
        entityId: entity?.id ?? null,
        metadata: { ...(metadata ?? {}), actorName: req?.cms?.fullName ?? 'System' },
        ip: req?.ip ?? null,
      });
  } catch (e) {
    logger.error({ err: e }, 'CMS audit write failed');
  }
}

// ------------------------------------------------------------------ settings

export async function getSiteSettings(): Promise<CmsSiteSettings> {
  const [row] = await db().select().from(schema.cmsSettings).where(eq(schema.cmsSettings.key, 'general'));
  return { ...DEFAULT_SITE_SETTINGS, ...((row?.value as Partial<CmsSiteSettings>) ?? {}) };
}

// ------------------------------------------------------------------ helpers

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 100);

async function validateSlug(type: CmsType, slug: string | null | undefined, title: string, selfId?: string): Promise<string | null> {
  if (!CMS_SLUG_TYPES.includes(type)) return null;
  const raw = slug?.trim() || slugify(title);
  const s = parse(type === 'page' ? pageSlugSchema : slugSchema, raw);
  const clash = await db()
    .select({ id: schema.cmsEntries.id })
    .from(schema.cmsEntries)
    .where(
      and(
        eq(schema.cmsEntries.type, type),
        isNull(schema.cmsEntries.deletedAt),
        or(eq(schema.cmsEntries.slug, s), eq(schema.cmsEntries.publishedSlug, s)),
        selfId ? ne(schema.cmsEntries.id, selfId) : undefined,
      ),
    );
  if (clash.length) throw new AppError('CONFLICT', `The URL "${s}" is already used by another ${type}`);
  return s;
}

/** Airport codes in content must be real airports from the airline sector list. */
async function validateAirports(ctx: AppContext, type: CmsType, data: Record<string, any>) {
  const codes = [
    ...(type === 'route' ? [data.origin, data.destination] : []),
    ...(type === 'destination' && data.airportCode ? [data.airportCode] : []),
    ...(type === 'article' && data.destinationCode ? [data.destinationCode] : []),
  ].filter(Boolean) as string[];
  if (!codes.length) return;
  const load = () => db().select({ code: schema.airports.code }).from(schema.airports).where(eq(schema.airports.isActive, true));
  let rows = await load();
  if (!rows.length && ctx.airlines.configured().length) {
    await syncAirports(ctx);
    rows = await load();
  }
  if (!rows.length) throw new AppError('PROVIDER_NOT_CONFIGURED', 'The airport list has not been synced from the airline yet, so airport codes cannot be checked.');
  const known = new Set(rows.map((r) => r.code));
  const bad = codes.filter((c) => !known.has(c));
  if (bad.length) throw new AppError('VALIDATION_ERROR', `Unknown airport code${bad.length > 1 ? 's' : ''}: ${bad.join(', ')}. Pick an airport served by the airline.`);
}

function validateData(type: CmsType, data: unknown) {
  return parse(TYPE_SCHEMAS[type], data) as Record<string, any>;
}

/** Things that must hold before content can go live. */
async function assertPublishable(ctx: AppContext, e: EntryRow) {
  const data = validateData(e.type as CmsType, e.data);
  await validateAirports(ctx, e.type as CmsType, data);
  if (e.type === 'promotion') {
    const text = `${e.title} ${data.description ?? ''} ${data.ctaLabel ?? ''}`;
    if (DISCOUNT_TERMS.test(text) && !data.pricingClaimConfirmed)
      throw new AppError('VALIDATION_ERROR', 'This promotion mentions a discount or offer. eYatra pricing has no discount engine, so confirm the offer is honoured by real airline pricing (tick “Pricing confirmed”) or reword it.');
  }
  if (e.endsAt && e.endsAt < new Date()) throw new AppError('VALIDATION_ERROR', 'The end date is in the past — update the display window first');
  return data;
}

async function addVersion(tx: Tx, e: EntryRow, action: Action, actorId: string | null, note?: string | null) {
  await tx.insert(schema.cmsEntryVersions).values({ entryId: e.id, version: e.version, action, status: e.status, title: e.title, slug: e.slug, data: e.data, note: note ?? null, actorId });
}

export async function getEntry(id: string): Promise<EntryRow> {
  const [e] = await db()
    .select()
    .from(schema.cmsEntries)
    .where(and(eq(schema.cmsEntries.id, id), isNull(schema.cmsEntries.deletedAt)));
  if (!e) throw new AppError('NOT_FOUND', 'Content not found');
  return e;
}

export async function getSingleton(type: CmsType): Promise<EntryRow | null> {
  const [e] = await db()
    .select()
    .from(schema.cmsEntries)
    .where(and(eq(schema.cmsEntries.type, type), isNull(schema.cmsEntries.deletedAt)))
    .orderBy(asc(schema.cmsEntries.createdAt))
    .limit(1);
  return e ?? null;
}

// ------------------------------------------------------------------ derived state

export type LiveState = 'live' | 'scheduled' | 'upcoming' | 'expired' | 'inactive' | 'not_live';

export function liveState(e: EntryRow, now = new Date()): LiveState {
  if (e.status === 'SCHEDULED') return 'scheduled';
  if (!e.publishedData) return 'not_live';
  if (!e.isActive) return 'inactive';
  if (e.endsAt && e.endsAt <= now) return 'expired';
  if (e.startsAt && e.startsAt > now) return 'upcoming';
  return 'live';
}

export function toAdminEntry(e: EntryRow, users?: Map<string, string>) {
  const name = (id: string | null) => (id ? users?.get(id) ?? null : null);
  return {
    id: e.id,
    type: e.type,
    slug: e.slug,
    title: e.title,
    status: e.status,
    data: e.data,
    publishedData: e.publishedData,
    publishedTitle: e.publishedTitle,
    publishedSlug: e.publishedSlug,
    publishedAt: e.publishedAt,
    scheduledAt: e.scheduledAt,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    displayOrder: e.displayOrder,
    isActive: e.isActive,
    reviewNote: e.reviewNote,
    assignedTo: e.assignedTo,
    assignedToName: name(e.assignedTo),
    createdBy: e.createdBy,
    createdByName: name(e.createdBy),
    updatedBy: e.updatedBy,
    updatedByName: name(e.updatedBy),
    version: e.version,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    liveState: liveState(e),
    hasUnpublishedChanges: !!e.publishedData && (JSON.stringify(e.publishedData) !== JSON.stringify(e.data) || e.publishedTitle !== e.title || e.publishedSlug !== e.slug),
  };
}

export async function userNames(): Promise<Map<string, string>> {
  const rows = await db().select({ id: schema.cmsUsers.id, fullName: schema.cmsUsers.fullName }).from(schema.cmsUsers);
  return new Map(rows.map((r) => [r.id, r.fullName]));
}

// ------------------------------------------------------------------ queries

export async function listEntries(q: { type?: CmsType; status?: string; search?: string; mine?: string; limit?: number }) {
  const where: SQL[] = [isNull(schema.cmsEntries.deletedAt)];
  if (q.type) where.push(eq(schema.cmsEntries.type, q.type));
  if (q.status) where.push(inArray(schema.cmsEntries.status, q.status.split(',')));
  if (q.search) where.push(or(ilike(schema.cmsEntries.title, `%${q.search}%`), ilike(schema.cmsEntries.slug, `%${q.search}%`))!);
  if (q.mine) where.push(or(eq(schema.cmsEntries.createdBy, q.mine), eq(schema.cmsEntries.assignedTo, q.mine))!);
  return db()
    .select()
    .from(schema.cmsEntries)
    .where(and(...where))
    .orderBy(asc(schema.cmsEntries.displayOrder), desc(schema.cmsEntries.updatedAt))
    .limit(q.limit ?? 500);
}

// ------------------------------------------------------------------ mutations

export async function createEntry(req: Request, type: CmsType, body: { title: string; slug?: string | null; data: unknown; startsAt?: string | null; endsAt?: string | null; displayOrder?: number; isActive?: boolean; assignedTo?: string | null }) {
  const actor = req.cms!;
  if (CMS_SINGLETONS.includes(type) && (await getSingleton(type))) throw new AppError('CONFLICT', `There is already a ${type} — edit it instead`);
  assertCanEdit(actor, { type, createdBy: actor.sub, assignedTo: null });
  const meta = parse(entryMetaSchema, body);
  const data = validateData(type, body.data);
  await validateAirports(req.ctx, type, data);
  const slug = await validateSlug(type, meta.slug, meta.title);
  checkWindow(meta.startsAt, meta.endsAt);
  let order = meta.displayOrder;
  if (order === undefined) {
    const [{ max }] = await db().select({ max: sql<number>`coalesce(max(${schema.cmsEntries.displayOrder}), -1)::int` }).from(schema.cmsEntries).where(and(eq(schema.cmsEntries.type, type), isNull(schema.cmsEntries.deletedAt)));
    order = max + 1;
  }
  const e = await db().transaction(async (tx) => {
    const [row] = await tx
      .insert(schema.cmsEntries)
      .values({
        type,
        slug,
        title: meta.title,
        status: 'DRAFT',
        data,
        startsAt: meta.startsAt ? new Date(meta.startsAt) : null,
        endsAt: meta.endsAt ? new Date(meta.endsAt) : null,
        displayOrder: order,
        isActive: meta.isActive ?? true,
        assignedTo: meta.assignedTo ?? null,
        createdBy: actor.sub,
        updatedBy: actor.sub,
      })
      .returning();
    await addVersion(tx, row, 'CREATE', actor.sub);
    return row;
  });
  await cmsAudit(req, 'entry.create', { type: 'cms_entry', id: e.id }, { contentType: type, title: e.title });
  return e;
}

function checkWindow(startsAt?: string | null, endsAt?: string | null) {
  if (startsAt && endsAt && new Date(endsAt) <= new Date(startsAt)) throw new AppError('VALIDATION_ERROR', 'End date must be after the start date');
}

/**
 * Save the working copy. Content changes send the entry back to DRAFT (it needs
 * review again); display settings (order, active, window, assignee) apply at once.
 */
export async function updateEntry(req: Request, id: string, body: Record<string, unknown>, opts: { seoOnly?: boolean } = {}) {
  const actor = req.cms!;
  const e = await getEntry(id);
  if (opts.seoOnly) {
    if (!hasArea(actor, 'seo')) throw new AppError('FORBIDDEN', 'You do not have permission to edit SEO');
    const strip = (d: unknown) => JSON.stringify({ ...(d as object), seo: undefined });
    const allowed = new Set(['data', 'slug', 'version']);
    if (Object.keys(body).some((k) => !allowed.has(k)) || strip(body.data) !== strip(e.data)) throw new AppError('FORBIDDEN', 'SEO editors can change SEO fields only');
  } else assertCanEdit(actor, e);
  if (body.version !== undefined && Number(body.version) !== e.version) throw new AppError('CONFLICT', 'Someone else saved this content after you opened it. Reload to see their changes.');
  const meta = parse(entryMetaSchema.partial(), body);
  const type = e.type as CmsType;
  const data = body.data !== undefined ? validateData(type, body.data) : (e.data as Record<string, any>);
  if (body.data !== undefined) await validateAirports(req.ctx, type, data);
  const title = meta.title ?? e.title;
  const slug = meta.slug !== undefined || meta.title !== undefined ? await validateSlug(type, meta.slug ?? e.slug, title, e.id) : e.slug;
  const startsAt = meta.startsAt !== undefined ? (meta.startsAt ? new Date(meta.startsAt) : null) : e.startsAt;
  const endsAt = meta.endsAt !== undefined ? (meta.endsAt ? new Date(meta.endsAt) : null) : e.endsAt;
  checkWindow(startsAt?.toISOString(), endsAt?.toISOString());
  if (meta.assignedTo !== undefined && meta.assignedTo !== e.assignedTo && !hasCap(actor, 'approve') && actor.policy.ownOnly) throw new AppError('FORBIDDEN', 'Only reviewers can reassign content');

  const contentChanged = JSON.stringify(data) !== JSON.stringify(e.data) || title !== e.title || slug !== e.slug;
  let status = e.status as CmsStatus;
  let scheduledAt = e.scheduledAt;
  if (contentChanged && status !== 'DRAFT') {
    status = 'DRAFT';
    scheduledAt = null;
  }
  const updated = await db().transaction(async (tx) => {
    const [row] = await tx
      .update(schema.cmsEntries)
      .set({
        title,
        slug,
        data,
        status,
        scheduledAt,
        startsAt,
        endsAt,
        displayOrder: meta.displayOrder ?? e.displayOrder,
        isActive: meta.isActive ?? e.isActive,
        assignedTo: meta.assignedTo !== undefined ? meta.assignedTo ?? null : e.assignedTo,
        updatedBy: actor.sub,
        updatedAt: new Date(),
        version: e.version + 1,
        reviewNote: contentChanged ? null : e.reviewNote,
      })
      .where(and(eq(schema.cmsEntries.id, id), eq(schema.cmsEntries.version, e.version)))
      .returning();
    if (!row) throw new AppError('CONFLICT', 'Someone else saved this content at the same time. Reload and try again.');
    await addVersion(tx, row, 'SAVE', actor.sub);
    return row;
  });
  // Display settings of live content changed → public output changed.
  if (e.publishedData) bustCmsCache();
  await cmsAudit(req, 'entry.save', { type: 'cms_entry', id }, { contentType: type, title, contentChanged });
  return updated;
}

/** Move a batch of entries of one type to a new display order. */
export async function reorderEntries(req: Request, type: CmsType, ids: string[]) {
  const actor = req.cms!;
  const rows = await db().select().from(schema.cmsEntries).where(and(eq(schema.cmsEntries.type, type), inArray(schema.cmsEntries.id, ids), isNull(schema.cmsEntries.deletedAt)));
  if (rows.length !== ids.length) throw new AppError('VALIDATION_ERROR', 'Unknown items in reorder list');
  rows.forEach((r) => assertCanEdit(actor, r));
  await db().transaction(async (tx) => {
    for (const [i, id] of ids.entries()) await tx.update(schema.cmsEntries).set({ displayOrder: i, updatedAt: new Date() }).where(eq(schema.cmsEntries.id, id));
  });
  bustCmsCache();
  await cmsAudit(req, 'entry.reorder', { type: 'cms_type', id: type }, { count: ids.length });
}

type Transition = 'submit' | 'approve' | 'reject' | 'publish' | 'schedule' | 'unpublish' | 'archive';

export async function transitionEntry(req: Request, id: string, action: Transition, opts: { note?: string; scheduledAt?: string } = {}) {
  const actor = req.cms!;
  const e = await getEntry(id);
  const settings = await getSiteSettings();
  const status = e.status as CmsStatus;
  const now = new Date();
  let set: Partial<EntryRow> = {};
  let versionAction: Action;

  switch (action) {
    case 'submit':
      assertCanEdit(actor, e);
      if (status !== 'DRAFT') throw new AppError('INVALID_STATE_TRANSITION', 'Only drafts can be submitted for review');
      validateData(e.type as CmsType, e.data);
      set = { status: 'IN_REVIEW', reviewNote: opts.note ?? null };
      versionAction = 'SUBMIT';
      break;
    case 'approve':
      if (!hasCap(actor, 'approve')) throw new AppError('FORBIDDEN', 'You do not have permission to approve content');
      if (status !== 'IN_REVIEW') throw new AppError('INVALID_STATE_TRANSITION', 'Only content in review can be approved');
      await assertPublishable(req.ctx, e);
      set = { status: 'APPROVED', reviewNote: opts.note ?? null };
      versionAction = 'APPROVE';
      break;
    case 'reject':
      if (!hasCap(actor, 'approve')) throw new AppError('FORBIDDEN', 'You do not have permission to review content');
      if (status !== 'IN_REVIEW' && status !== 'APPROVED') throw new AppError('INVALID_STATE_TRANSITION', 'Only content in review or approved can be sent back');
      if (!opts.note?.trim()) throw new AppError('VALIDATION_ERROR', 'Tell the author what to change');
      set = { status: 'DRAFT', reviewNote: opts.note.trim().slice(0, 1000) };
      versionAction = 'REJECT';
      break;
    case 'publish':
    case 'schedule': {
      if (!hasCap(actor, 'publish')) throw new AppError('FORBIDDEN', 'You do not have permission to publish content');
      if (status === 'PUBLISHED' && !toAdminEntry(e).hasUnpublishedChanges) throw new AppError('INVALID_STATE_TRANSITION', 'Already published');
      if (status === 'ARCHIVED') throw new AppError('INVALID_STATE_TRANSITION', 'Restore archived content to a draft first');
      if (settings.requireApproval && status !== 'APPROVED' && !hasCap(actor, 'approve'))
        throw new AppError('FORBIDDEN', 'This content must be approved before it is published');
      const data = await assertPublishable(req.ctx, e);
      if (action === 'schedule') {
        const at = opts.scheduledAt ? new Date(opts.scheduledAt) : null;
        if (!at || Number.isNaN(at.getTime())) throw new AppError('VALIDATION_ERROR', 'Choose a publication date and time');
        if (at.getTime() < now.getTime() + 60_000) throw new AppError('VALIDATION_ERROR', 'Schedule at least one minute in the future (or publish now)');
        set = { status: 'SCHEDULED', scheduledAt: at, data };
        versionAction = 'SCHEDULE';
      } else {
        set = { status: 'PUBLISHED', data, publishedData: data, publishedTitle: e.title, publishedSlug: e.slug, publishedAt: now, publishedBy: actor.sub, scheduledAt: null, reviewNote: null };
        versionAction = 'PUBLISH';
      }
      break;
    }
    case 'unpublish':
      if (!hasCap(actor, 'publish')) throw new AppError('FORBIDDEN', 'You do not have permission to unpublish content');
      if (!e.publishedData && status !== 'SCHEDULED') throw new AppError('INVALID_STATE_TRANSITION', 'This content is not live');
      if (CMS_SINGLETONS.includes(e.type as CmsType)) throw new AppError('INVALID_STATE_TRANSITION', 'The homepage layout, navigation and footer are always live — edit and republish instead');
      set = { status: status === 'SCHEDULED' ? 'APPROVED' : 'DRAFT', publishedData: null, publishedTitle: null, publishedSlug: null, publishedAt: null, scheduledAt: null };
      versionAction = 'UNPUBLISH';
      break;
    case 'archive':
      if (CMS_SINGLETONS.includes(e.type as CmsType)) throw new AppError('INVALID_STATE_TRANSITION', 'This item cannot be archived');
      if (e.publishedData || status === 'SCHEDULED' ? !hasCap(actor, 'publish') : !canEditSafe(actor, e)) throw new AppError('FORBIDDEN', 'You do not have permission to archive this content');
      set = { status: 'ARCHIVED', publishedData: null, publishedTitle: null, publishedSlug: null, publishedAt: null, scheduledAt: null };
      versionAction = 'ARCHIVE';
      break;
  }

  const updated = await db().transaction(async (tx) => {
    const [row] = await tx
      .update(schema.cmsEntries)
      .set({ ...set, updatedBy: actor.sub, updatedAt: now, version: e.version + 1 })
      .where(and(eq(schema.cmsEntries.id, id), eq(schema.cmsEntries.version, e.version)))
      .returning();
    if (!row) throw new AppError('CONFLICT', 'This content changed while you were working. Reload and try again.');
    await addVersion(tx, row, versionAction, actor.sub, opts.note);
    return row;
  });
  if (['publish', 'unpublish', 'archive'].includes(action)) bustCmsCache();
  await cmsAudit(req, `entry.${action}`, { type: 'cms_entry', id }, { contentType: e.type, title: e.title, from: status, to: updated.status, scheduledAt: updated.scheduledAt, note: opts.note });
  return updated;
}

function canEditSafe(actor: CmsActor, e: EntryRow) {
  try {
    assertCanEdit(actor, e);
    return true;
  } catch {
    return false;
  }
}

/** Restore an archived entry, or an old version, as a new draft. */
export async function restoreEntry(req: Request, id: string, versionId?: string) {
  const actor = req.cms!;
  const e = await getEntry(id);
  assertCanEdit(actor, e);
  let title = e.title;
  let slug = e.slug;
  let data = e.data;
  if (versionId) {
    const [v] = await db()
      .select()
      .from(schema.cmsEntryVersions)
      .where(and(eq(schema.cmsEntryVersions.id, versionId), eq(schema.cmsEntryVersions.entryId, id)));
    if (!v) throw new AppError('NOT_FOUND', 'Version not found');
    title = v.title;
    data = validateData(e.type as CmsType, v.data);
    slug = await validateSlug(e.type as CmsType, v.slug, v.title, e.id);
  } else if (e.status !== 'ARCHIVED') throw new AppError('INVALID_STATE_TRANSITION', 'Only archived content can be restored');
  const updated = await db().transaction(async (tx) => {
    const [row] = await tx
      .update(schema.cmsEntries)
      .set({ title, slug, data, status: 'DRAFT', scheduledAt: null, updatedBy: actor.sub, updatedAt: new Date(), version: e.version + 1 })
      .where(and(eq(schema.cmsEntries.id, id), eq(schema.cmsEntries.version, e.version)))
      .returning();
    if (!row) throw new AppError('CONFLICT', 'This content changed while you were working. Reload and try again.');
    await addVersion(tx, row, 'RESTORE', actor.sub, versionId ? 'Restored an earlier version' : 'Restored from archive');
    return row;
  });
  await cmsAudit(req, 'entry.restore', { type: 'cms_entry', id }, { contentType: e.type, title, versionId });
  return updated;
}

export async function softDeleteEntry(req: Request, id: string) {
  const actor = req.cms!;
  const e = await getEntry(id);
  if (CMS_SINGLETONS.includes(e.type as CmsType)) throw new AppError('INVALID_STATE_TRANSITION', 'This item cannot be deleted');
  assertCanEdit(actor, e);
  if ((e.publishedData || e.status === 'SCHEDULED') && !hasCap(actor, 'publish')) throw new AppError('FORBIDDEN', 'Live content can only be deleted by a publisher — ask them to unpublish it first');
  await db()
    .update(schema.cmsEntries)
    .set({ deletedAt: new Date(), publishedData: null, publishedSlug: null, publishedTitle: null, scheduledAt: null, updatedBy: actor.sub, updatedAt: new Date() })
    .where(eq(schema.cmsEntries.id, id));
  if (e.publishedData) bustCmsCache();
  await cmsAudit(req, 'entry.delete', { type: 'cms_entry', id }, { contentType: e.type, title: e.title });
}

export async function listVersions(id: string) {
  return db().select().from(schema.cmsEntryVersions).where(eq(schema.cmsEntryVersions.entryId, id)).orderBy(desc(schema.cmsEntryVersions.createdAt)).limit(100);
}

// ------------------------------------------------------------------ scheduled publishing

let lastPromotion = 0;

/** Publish every SCHEDULED entry whose time has come. Safe to run concurrently (CAS on status). */
export async function promoteScheduled(now = new Date()): Promise<number> {
  lastPromotion = Date.now();
  const due = await db()
    .select()
    .from(schema.cmsEntries)
    .where(and(eq(schema.cmsEntries.status, 'SCHEDULED'), isNotNull(schema.cmsEntries.scheduledAt), lte(schema.cmsEntries.scheduledAt, now), isNull(schema.cmsEntries.deletedAt)));
  let n = 0;
  for (const e of due) {
    const ok = await db().transaction(async (tx) => {
      const [row] = await tx
        .update(schema.cmsEntries)
        .set({ status: 'PUBLISHED', publishedData: e.data, publishedTitle: e.title, publishedSlug: e.slug, publishedAt: e.scheduledAt ?? now, publishedBy: e.updatedBy, scheduledAt: null, version: e.version + 1, updatedAt: now })
        .where(and(eq(schema.cmsEntries.id, e.id), eq(schema.cmsEntries.status, 'SCHEDULED'), eq(schema.cmsEntries.version, e.version)))
        .returning();
      if (row) await addVersion(tx, row, 'PUBLISH', null, 'Published on schedule');
      return !!row;
    });
    if (ok) {
      n++;
      await cmsAudit(null, 'entry.publish', { type: 'cms_entry', id: e.id }, { contentType: e.type, title: e.title, scheduled: true });
    }
  }
  if (n) {
    bustCmsCache();
    logger.info({ count: n }, 'Published scheduled CMS content');
  }
  return n;
}

/** Called from public reads so scheduled content appears on time even between job ticks. */
export async function promoteScheduledIfDue() {
  if (Date.now() - lastPromotion < 10_000) return;
  try {
    await promoteScheduled();
  } catch (e) {
    logger.warn({ err: e }, 'Scheduled publish check failed');
  }
}
/** Tests. */
export const resetPromotionThrottle = () => (lastPromotion = 0);
