import { and, asc, eq, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import type { CmsImage, CmsType, FooterData, HomepageData, NavItem, PublicEntry, PublicHomepage, PublicSite } from '@eyatra/shared';
import { HOME_SECTION_KEYS } from '@eyatra/shared';
import { db, schema } from '../../db/client';
import { AppError } from '../../core/errors';
import { getSiteSettings, type EntryRow } from './cms-entries.service';
import { loadImages } from './cms-media';
import { collectImageIds } from './cms-schemas';

/**
 * Read side of the CMS for the customer app. Without preview only the published
 * snapshot is ever read; drafts, archived, deleted, inactive and out-of-window
 * entries never leave the database.
 */

function visible(type: CmsType, preview: boolean, now: Date): SQL {
  const base: SQL[] = [eq(schema.cmsEntries.type, type), isNull(schema.cmsEntries.deletedAt), eq(schema.cmsEntries.isActive, true)];
  if (preview) {
    base.push(ne(schema.cmsEntries.status, 'ARCHIVED'));
    base.push(or(isNull(schema.cmsEntries.endsAt), sql`${schema.cmsEntries.endsAt} > ${now}`)!);
  } else {
    base.push(isNotNull(schema.cmsEntries.publishedData));
    base.push(or(isNull(schema.cmsEntries.startsAt), sql`${schema.cmsEntries.startsAt} <= ${now}`)!);
    base.push(or(isNull(schema.cmsEntries.endsAt), sql`${schema.cmsEntries.endsAt} > ${now}`)!);
  }
  return and(...base)!;
}

function view(e: EntryRow, preview: boolean) {
  return {
    data: (preview ? e.data : e.publishedData) as Record<string, any>,
    title: preview ? e.title : e.publishedTitle ?? e.title,
    slug: preview ? e.slug : e.publishedSlug,
  };
}

/** Replace every `xImageId` with a resolved `xImage` (deep). */
function resolveImages(value: any, images: Map<string, CmsImage>): any {
  if (Array.isArray(value)) return value.map((v) => resolveImages(v, images));
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (/ImageId$|^imageId$/.test(k)) {
        out[k === 'imageId' ? 'image' : k.replace(/Id$/, '')] = typeof v === 'string' ? images.get(v) ?? null : null;
      } else out[k] = resolveImages(v, images);
    }
    return out;
  }
  return value;
}

async function activeAirports(): Promise<Set<string> | null> {
  const rows = await db().select({ code: schema.airports.code }).from(schema.airports).where(eq(schema.airports.isActive, true));
  return rows.length ? new Set(rows.map((r) => r.code)) : null;
}

/** Drop routes/destinations whose airports aren't (or are no longer) in the airline network. */
function airportOk(type: CmsType, data: Record<string, any>, airports: Set<string> | null) {
  if (!airports) return true;
  if (type === 'route') return airports.has(data.origin) && airports.has(data.destination);
  if (type === 'destination') return !data.airportCode || airports.has(data.airportCode);
  return true;
}

async function toPublic<T extends CmsType>(rows: EntryRow[], preview: boolean): Promise<PublicEntry<T>[]> {
  const airports = rows.some((r) => r.type === 'route' || r.type === 'destination') ? await activeAirports() : null;
  const views = rows.map((r) => ({ r, v: view(r, preview) })).filter(({ r, v }) => v.data && airportOk(r.type as CmsType, v.data, airports));
  const ids = new Set<string>();
  views.forEach(({ v }) => collectImageIds(v.data, ids));
  const images = await loadImages(ids);
  return views.map(({ r, v }) => ({
    id: r.id,
    type: r.type as T,
    slug: v.slug,
    title: v.title,
    displayOrder: r.displayOrder,
    publishedAt: r.publishedAt?.toISOString() ?? null,
    updatedAt: r.updatedAt.toISOString(),
    startsAt: r.startsAt?.toISOString() ?? null,
    endsAt: r.endsAt?.toISOString() ?? null,
    data: resolveImages(v.data, images),
  }));
}

export async function publicList<T extends CmsType>(type: T, preview: boolean, extra?: SQL): Promise<PublicEntry<T>[]> {
  const rows = await db()
    .select()
    .from(schema.cmsEntries)
    .where(and(visible(type, preview, new Date()), extra))
    .orderBy(asc(schema.cmsEntries.displayOrder), asc(schema.cmsEntries.createdAt));
  return toPublic<T>(rows, preview);
}

async function publicSingleton<T extends CmsType>(type: T, preview: boolean): Promise<PublicEntry<T> | null> {
  return (await publicList(type, preview))[0] ?? null;
}

const byPriority = (a: PublicEntry<'promotion'>, b: PublicEntry<'promotion'>) => (b.data.priority ?? 0) - (a.data.priority ?? 0) || a.displayOrder - b.displayOrder;

export async function publicPromotions(preview: boolean, placement?: string) {
  const all = await publicList('promotion', preview);
  return all.filter((p) => !placement || p.data.placement === placement).sort(byPriority);
}

function articleDate(a: PublicEntry<'article'>) {
  return a.data.publishDate || a.publishedAt?.slice(0, 10) || a.updatedAt.slice(0, 10);
}
const byDateDesc = (a: PublicEntry<'article'>, b: PublicEntry<'article'>) => articleDate(b).localeCompare(articleDate(a));

/** Article bodies are big; lists send everything but the body. */
const withoutBody = (a: PublicEntry<'article'>): PublicEntry<'article'> => ({ ...a, data: { ...a.data, body: '' } });

export async function publicArticles(preview: boolean, q: { category?: string; page?: number; pageSize?: number } = {}) {
  const all = (await publicList('article', preview)).sort(byDateDesc);
  const filtered = q.category ? all.filter((a) => a.data.category === q.category) : all;
  const pageSize = q.pageSize ?? 12;
  const page = Math.max(1, q.page ?? 1);
  return {
    total: filtered.length,
    page,
    pageSize,
    categories: [...new Set(all.map((a) => a.data.category))],
    articles: filtered.slice((page - 1) * pageSize, page * pageSize).map(withoutBody),
  };
}

async function bySlug<T extends 'article' | 'page'>(type: T, slug: string, preview: boolean) {
  const col = preview ? schema.cmsEntries.slug : schema.cmsEntries.publishedSlug;
  const [item] = await publicList(type, preview, eq(col, slug));
  if (!item) throw new AppError('NOT_FOUND', type === 'page' ? 'Page not found' : 'Article not found');
  return item;
}

export async function publicArticle(slug: string, preview: boolean) {
  const article = await bySlug('article', slug, preview);
  const related = (await publicList('article', preview))
    .filter((a) => a.id !== article.id)
    .sort((a, b) => Number(b.data.category === article.data.category) - Number(a.data.category === article.data.category) || byDateDesc(a, b))
    .slice(0, 3)
    .map(withoutBody);
  return { article, related };
}

export const publicPage = (slug: string, preview: boolean) => bySlug('page', slug, preview);

const DEFAULT_LAYOUT: HomepageData = { sections: HOME_SECTION_KEYS.map((key) => ({ key, enabled: true })) };

export async function publicHomepage(preview: boolean): Promise<PublicHomepage> {
  const [layout, heroes, banners, destinations, routes, articles, features, promotions] = await Promise.all([
    publicSingleton('homepage', preview),
    publicList('hero', preview),
    publicList('banner', preview),
    publicList('destination', preview),
    publicList('route', preview),
    publicArticles(preview, { pageSize: 4 }),
    publicList('feature', preview),
    publicPromotions(preview),
  ]);
  return {
    layout: (layout?.data as HomepageData) ?? DEFAULT_LAYOUT,
    hero: heroes[0] ?? null,
    banners,
    destinations: destinations.sort((a, b) => Number(!!b.data.featured) - Number(!!a.data.featured) || a.displayOrder - b.displayOrder),
    routes,
    articles: articles.articles,
    features,
    promotions: promotions.filter((p) => p.data.placement === 'HOME_STRIP' || p.data.placement === 'HOME_SECTION'),
    preview,
  };
}

const enabledNav = (items: NavItem[]): NavItem[] => items.filter((i) => i.enabled).map((i) => ({ ...i, children: enabledNav(i.children ?? []) }));

export async function publicSite(preview: boolean): Promise<PublicSite> {
  const [nav, footer, settings, announcements] = await Promise.all([
    publicSingleton('navigation', preview),
    publicSingleton('footer', preview),
    getSiteSettings(),
    publicPromotions(preview, 'SITE_BANNER'),
  ]);
  const og = settings.defaultOgImageId ? (await loadImages([settings.defaultOgImageId])).get(settings.defaultOgImageId) ?? null : null;
  return {
    navigation: enabledNav((nav?.data.items as NavItem[]) ?? []),
    footer: (footer?.data as FooterData) ?? null,
    settings: { siteName: settings.siteName, titleTemplate: settings.titleTemplate, defaultDescription: settings.defaultDescription, defaultOgImage: og },
    announcements: announcements.slice(0, 1),
    preview,
  };
}

const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);

/** sitemap.xml from published, indexable pages and articles. */
export async function sitemapXml(baseUrl: string): Promise<string> {
  const base = baseUrl.replace(/\/$/, '');
  const [pages, articles, home] = await Promise.all([publicList('page', false), publicList('article', false), publicSingleton('homepage', false)]);
  const urls: { loc: string; lastmod: string; priority: string }[] = [
    { loc: `${base}/`, lastmod: (home?.updatedAt ?? new Date().toISOString()).slice(0, 10), priority: '1.0' },
    { loc: `${base}/inspiration`, lastmod: new Date().toISOString().slice(0, 10), priority: '0.6' },
  ];
  for (const p of pages) if (p.slug && p.data.seo?.robotsIndex !== false) urls.push({ loc: `${base}/${p.slug}`, lastmod: (p.publishedAt ?? p.updatedAt).slice(0, 10), priority: '0.5' });
  for (const a of articles) if (a.slug && a.data.seo?.robotsIndex !== false) urls.push({ loc: `${base}/inspiration/${a.slug}`, lastmod: (a.publishedAt ?? a.updatedAt).slice(0, 10), priority: '0.7' });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${xml(u.loc)}</loc><lastmod>${u.lastmod}</lastmod><priority>${u.priority}</priority></url>`)
    .join('\n')}\n</urlset>\n`;
}
