import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp, { type Metadata } from 'sharp';
import { and, desc, eq, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { CmsImage } from '@eyatra/shared';
import { env } from '../../config/env';
import { db, schema } from '../../db/client';
import { AppError } from '../../core/errors';

// ------------------------------------------------------------------ storage driver

/** Where media bytes live. Swap for an S3-compatible driver without touching callers. */
export interface IMediaStorage {
  put(key: string, bytes: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  remove(key: string): Promise<void>;
}

class LocalDiskStorage implements IMediaStorage {
  constructor(private readonly root: string) {}
  private file(key: string) {
    // Keys are generated server-side; still refuse anything that could escape the root.
    if (!/^[a-z0-9/_.-]+$/i.test(key) || key.includes('..')) throw new AppError('VALIDATION_ERROR', 'Invalid media key');
    return path.join(this.root, key);
  }
  async put(key: string, bytes: Buffer) {
    const f = this.file(key);
    await fs.mkdir(path.dirname(f), { recursive: true });
    await fs.writeFile(f, bytes);
  }
  async get(key: string) {
    try {
      return await fs.readFile(this.file(key));
    } catch {
      return null;
    }
  }
  async remove(key: string) {
    await fs.rm(this.file(key), { force: true });
  }
}

let storage: IMediaStorage | null = null;
export function mediaStorage(): IMediaStorage {
  storage ??= new LocalDiskStorage(path.resolve(process.cwd(), env().MEDIA_STORAGE_DIR));
  return storage;
}
/** Tests. */
export function setMediaStorage(s: IMediaStorage) {
  storage = s;
}

// ------------------------------------------------------------------ processing

const SIGNATURES: { mime: string; test: (b: Buffer) => boolean }[] = [
  { mime: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/webp', test: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
  { mime: 'image/gif', test: (b) => b.subarray(0, 4).toString() === 'GIF8' },
];

export const sniffImage = (b: Buffer) => SIGNATURES.find((s) => s.test(b))?.mime ?? null;

export const VARIANT_WIDTHS = [480, 960, 1600];
const MAX_PIXELS = 40_000_000;

interface Variant {
  width: number;
  key: string;
  size: number;
}

/** Validate, strip metadata, and produce responsive WebP variants. The original is re-encoded too. */
async function processImage(bytes: Buffer, baseKey: string) {
  const mime = sniffImage(bytes);
  if (!mime) throw new AppError('VALIDATION_ERROR', 'Only JPEG, PNG, WebP or GIF images can be uploaded');
  let meta: Metadata;
  try {
    meta = await sharp(bytes, { limitInputPixels: MAX_PIXELS }).metadata();
  } catch {
    throw new AppError('VALIDATION_ERROR', 'This file is not a readable image');
  }
  if (!meta.width || !meta.height) throw new AppError('VALIDATION_ERROR', 'Could not read image dimensions');
  const animated = (meta.pages ?? 1) > 1;
  // Re-encoding drops EXIF/GPS and any appended payload.
  const original = animated
    ? await sharp(bytes, { animated: true, limitInputPixels: MAX_PIXELS }).webp({ quality: 82 }).toBuffer()
    : await sharp(bytes, { limitInputPixels: MAX_PIXELS }).rotate().webp({ quality: 84 }).toBuffer();
  const variants: Variant[] = [];
  const outputs: { key: string; bytes: Buffer }[] = [{ key: `${baseKey}/original.webp`, bytes: original }];
  for (const w of VARIANT_WIDTHS) {
    if (w >= meta.width) continue;
    const buf = await sharp(bytes, { animated, limitInputPixels: MAX_PIXELS }).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    const key = `${baseKey}/w${w}.webp`;
    outputs.push({ key, bytes: buf });
    variants.push({ width: w, key, size: buf.length });
  }
  const oriented = (meta.orientation ?? 1) >= 5;
  return {
    mime,
    width: oriented ? meta.height : meta.width,
    height: oriented ? meta.width : meta.height,
    original,
    outputs,
    variants,
  };
}

const FOLDERS = ['general', 'banners', 'destinations', 'articles', 'logos'] as const;
export type MediaFolder = (typeof FOLDERS)[number];
export const isFolder = (f: unknown): f is MediaFolder => typeof f === 'string' && (FOLDERS as readonly string[]).includes(f);

export async function uploadMedia(input: { bytes: Buffer; fileName: string; alt?: string; folder?: string; userId: string }) {
  const max = env().MEDIA_MAX_UPLOAD_MB * 1024 * 1024;
  if (!input.bytes.length) throw new AppError('VALIDATION_ERROR', 'Empty file');
  if (input.bytes.length > max) throw new AppError('VALIDATION_ERROR', `Images must be under ${env().MEDIA_MAX_UPLOAD_MB} MB`);
  const baseKey = `${new Date().toISOString().slice(0, 7)}/${randomUUID()}`;
  const p = await processImage(input.bytes, baseKey);
  for (const o of p.outputs) await mediaStorage().put(o.key, o.bytes);
  const name = input.fileName.replace(/[^\w .()-]/g, '_').slice(0, 200) || 'image';
  const [row] = await db()
    .insert(schema.cmsMedia)
    .values({
      storageKey: `${baseKey}/original.webp`,
      originalName: name,
      mimeType: p.mime,
      size: p.original.length,
      width: p.width,
      height: p.height,
      alt: (input.alt ?? '').slice(0, 300),
      folder: isFolder(input.folder) ? input.folder : 'general',
      variants: p.variants,
      uploadedBy: input.userId,
    })
    .returning();
  return row;
}

/** Replace the bytes of an existing media item, keeping its id (so every reference updates). */
export async function replaceMedia(id: string, bytes: Buffer, fileName: string) {
  const [old] = await db().select().from(schema.cmsMedia).where(and(eq(schema.cmsMedia.id, id), isNull(schema.cmsMedia.deletedAt)));
  if (!old) throw new AppError('NOT_FOUND', 'Media not found');
  const baseKey = `${new Date().toISOString().slice(0, 7)}/${randomUUID()}`;
  const p = await processImage(bytes, baseKey);
  for (const o of p.outputs) await mediaStorage().put(o.key, o.bytes);
  const [row] = await db()
    .update(schema.cmsMedia)
    .set({ storageKey: `${baseKey}/original.webp`, originalName: fileName.replace(/[^\w .()-]/g, '_').slice(0, 200) || old.originalName, mimeType: p.mime, size: p.original.length, width: p.width, height: p.height, variants: p.variants, updatedAt: new Date() })
    .where(eq(schema.cmsMedia.id, id))
    .returning();
  await removeFiles(old);
  return row;
}

async function removeFiles(m: { storageKey: string; variants: unknown }) {
  await mediaStorage().remove(m.storageKey);
  for (const v of (m.variants as Variant[]) ?? []) await mediaStorage().remove(v.key);
}

export type MediaRow = typeof schema.cmsMedia.$inferSelect;

export const fileUrl = (key: string) => `/api/cms/media/file/${key}`;

export function toPublicImage(m: MediaRow): CmsImage {
  const variants = (m.variants as Variant[]) ?? [];
  const srcset = [...variants.map((v) => `${fileUrl(v.key)} ${v.width}w`), m.width ? `${fileUrl(m.storageKey)} ${m.width}w` : ''].filter(Boolean).join(', ');
  return { id: m.id, url: fileUrl(m.storageKey), srcset, width: m.width, height: m.height, alt: m.alt };
}

export function toAdminMedia(m: MediaRow, usage?: number) {
  return {
    ...toPublicImage(m),
    originalName: m.originalName,
    mimeType: m.mimeType,
    size: m.size,
    folder: m.folder,
    variants: m.variants,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
    usage,
  };
}

/** Number of content entries referencing this media (working or live copy). */
export async function mediaUsage(id: string): Promise<number> {
  const [r] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.cmsEntries)
    .where(and(isNull(schema.cmsEntries.deletedAt), or(sql`${schema.cmsEntries.data}::text like ${'%' + id + '%'}`, sql`coalesce(${schema.cmsEntries.publishedData}::text,'') like ${'%' + id + '%'}`)));
  const [s] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.cmsSettings)
    .where(sql`${schema.cmsSettings.value}::text like ${'%' + id + '%'}`);
  return r.n + s.n;
}

export async function listMedia(q: { search?: string; folder?: string; type?: string; page: number; pageSize: number }) {
  const where: SQL[] = [isNull(schema.cmsMedia.deletedAt)];
  if (q.search) where.push(or(ilike(schema.cmsMedia.originalName, `%${q.search}%`), ilike(schema.cmsMedia.alt, `%${q.search}%`))!);
  if (isFolder(q.folder)) where.push(eq(schema.cmsMedia.folder, q.folder));
  if (q.type) where.push(eq(schema.cmsMedia.mimeType, q.type));
  const cond = and(...where);
  const [{ total }] = await db().select({ total: sql<number>`count(*)::int` }).from(schema.cmsMedia).where(cond);
  const rows = await db()
    .select()
    .from(schema.cmsMedia)
    .where(cond)
    .orderBy(desc(schema.cmsMedia.createdAt))
    .limit(q.pageSize)
    .offset((q.page - 1) * q.pageSize);
  return { total, rows };
}

export async function deleteMedia(id: string) {
  const [m] = await db().select().from(schema.cmsMedia).where(and(eq(schema.cmsMedia.id, id), isNull(schema.cmsMedia.deletedAt)));
  if (!m) throw new AppError('NOT_FOUND', 'Media not found');
  const used = await mediaUsage(id);
  if (used > 0) throw new AppError('CONFLICT', `This image is used by ${used} content item${used === 1 ? '' : 's'}. Remove it there first.`);
  await db().update(schema.cmsMedia).set({ deletedAt: new Date() }).where(eq(schema.cmsMedia.id, id));
  await removeFiles(m);
}

/** Resolve media ids → public images (only non-deleted). */
export async function loadImages(ids: Iterable<string>): Promise<Map<string, CmsImage>> {
  const list = [...new Set(ids)].filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  const out = new Map<string, CmsImage>();
  if (!list.length) return out;
  const rows = await db()
    .select()
    .from(schema.cmsMedia)
    .where(and(isNull(schema.cmsMedia.deletedAt), sql`${schema.cmsMedia.id} in (${sql.join(list.map((x) => sql`${x}::uuid`), sql`, `)})`));
  for (const r of rows) out.set(r.id, toPublicImage(r));
  return out;
}
