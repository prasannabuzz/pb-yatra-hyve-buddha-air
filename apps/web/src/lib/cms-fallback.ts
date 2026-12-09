/**
 * Built-in content: the CMS launch content rendered locally. Used (1) in the
 * design preview (/preview/customer), which never reaches the API, and (2) for
 * navigation/footer only, when the CMS API can't be reached at all.
 */
import { LAUNCH_CONTENT, type CmsType, type HomepageData, type PublicEntry, type PublicHomepage, type PublicSite } from '@eyatra/shared';
import { CmsError } from './cms';

const now = new Date().toISOString();

function entries<T extends CmsType>(type: T): PublicEntry<T>[] {
  return LAUNCH_CONTENT.filter((s) => s.type === type && s.publish !== false).map((s, i) => {
    const data: Record<string, any> = {};
    for (const [k, v] of Object.entries(s.data)) {
      if (/ImageId$|^imageId$/.test(k)) data[k === 'imageId' ? 'image' : k.replace(/Id$/, '')] = null;
      else data[k] = v;
    }
    return { id: `launch-${type}-${i}`, type, slug: s.slug ?? null, title: s.title, displayOrder: s.order ?? i, publishedAt: now, updatedAt: now, startsAt: null, endsAt: null, data } as PublicEntry<T>;
  });
}

export function fallbackSite(): PublicSite {
  return {
    navigation: (entries('navigation')[0]?.data.items ?? []) as PublicSite['navigation'],
    footer: (entries('footer')[0]?.data ?? null) as PublicSite['footer'],
    settings: { siteName: 'eYatra', titleTemplate: '%s · eYatra', defaultDescription: 'Book domestic flights in Nepal with transparent fares.', defaultOgImage: null },
    announcements: [],
    preview: false,
  };
}

function homepage(): PublicHomepage {
  const articles = entries('article').map((a) => ({ ...a, data: { ...a.data, body: '' } }));
  return {
    layout: entries('homepage')[0].data as HomepageData,
    hero: entries('hero')[0] ?? null,
    banners: [],
    destinations: entries('destination'),
    routes: entries('route'),
    articles,
    features: entries('feature'),
    promotions: [],
    preview: false,
  };
}

/** The design preview's stand-in for /api/cms. */
export async function demoCms<T>(path: string): Promise<T> {
  const p = path.split('?')[0];
  if (p === '/site') return fallbackSite() as T;
  if (p === '/homepage') return homepage() as T;
  if (p === '/promotions') return { promotions: [] } as T;
  if (p === '/articles') {
    const articles = homepage().articles;
    return { total: articles.length, page: 1, pageSize: 12, categories: [...new Set(articles.map((a) => a.data.category))], articles } as T;
  }
  const art = p.match(/^\/articles\/(.+)$/);
  if (art) {
    const article = entries('article').find((a) => a.slug === art[1]);
    if (!article) throw new CmsError(404, 'Article not found');
    return { article, related: homepage().articles.filter((a) => a.slug !== art[1]).slice(0, 3) } as T;
  }
  const page = p.match(/^\/pages\/(.+)$/);
  if (page) {
    const found = entries('page').find((x) => x.slug === page[1]);
    if (!found) throw new CmsError(404, 'Page not found');
    return { page: found } as T;
  }
  throw new CmsError(404, 'Not found');
}
