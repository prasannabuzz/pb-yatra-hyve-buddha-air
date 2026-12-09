import { eq, sql } from 'drizzle-orm';
import { DEFAULT_CMS_PERMISSIONS, DEFAULT_SITE_SETTINGS, LAUNCH_CONTENT } from '@eyatra/shared';
import type { Env } from '../../config/env';
import type { Db } from '../../db/client';
import { schema } from '../../db/client';
import { logger } from '../../core/logger';
import { hashPassword } from '../auth/auth';

export { LAUNCH_CONTENT };

/** Settings + launch content, once. Safe to call on every boot. */
export async function ensureCmsSeed(db: Db, env: Env) {
  await db.insert(schema.cmsSettings).values({ key: 'general', value: { ...DEFAULT_SITE_SETTINGS, customerSiteUrl: env.PUBLIC_WEB_URL } }).onConflictDoNothing();
  await db.insert(schema.cmsSettings).values({ key: 'permissions', value: DEFAULT_CMS_PERMISSIONS }).onConflictDoNothing();
  if (!env.CMS_SEED_CONTENT) return;
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.cmsEntries);
  const [marker] = await db.select().from(schema.cmsSettings).where(eq(schema.cmsSettings.key, 'seeded'));
  if (n > 0 || marker) return;
  const now = new Date();
  await db.transaction(async (tx) => {
    for (const s of LAUNCH_CONTENT) {
      const live = s.publish !== false;
      const [row] = await tx
        .insert(schema.cmsEntries)
        .values({
          type: s.type,
          slug: s.slug ?? null,
          title: s.title,
          status: live ? 'PUBLISHED' : 'DRAFT',
          data: s.data,
          publishedData: live ? s.data : null,
          publishedTitle: live ? s.title : null,
          publishedSlug: live ? s.slug ?? null : null,
          publishedAt: live ? now : null,
          displayOrder: s.order ?? 0,
        })
        .returning();
      await tx.insert(schema.cmsEntryVersions).values({ entryId: row.id, version: 1, action: live ? 'PUBLISH' : 'CREATE', status: row.status, title: row.title, slug: row.slug, data: row.data, note: 'Launch content (previously hardcoded in the customer app)' });
    }
    await tx.insert(schema.cmsSettings).values({ key: 'seeded', value: { at: now.toISOString() } });
  });
  logger.info({ entries: LAUNCH_CONTENT.length }, 'Seeded CMS launch content');
}

/** First CMS Super Admin from CMS_BOOTSTRAP_* (or ADMIN_BOOTSTRAP_*). */
export async function ensureCmsBootstrapUser(db: Db, env: Env): Promise<string | null> {
  const email = (env.CMS_BOOTSTRAP_EMAIL ?? env.ADMIN_BOOTSTRAP_EMAIL)?.toLowerCase();
  const password = env.CMS_BOOTSTRAP_PASSWORD ?? env.ADMIN_BOOTSTRAP_PASSWORD;
  if (!email || !password) return null;
  const [exists] = await db.select({ id: schema.cmsUsers.id }).from(schema.cmsUsers).where(eq(schema.cmsUsers.email, email));
  if (exists) return null;
  await db.insert(schema.cmsUsers).values({ email, fullName: 'CMS Super Admin', role: 'SUPER_ADMIN', passwordHash: await hashPassword(password) });
  return email;
}
