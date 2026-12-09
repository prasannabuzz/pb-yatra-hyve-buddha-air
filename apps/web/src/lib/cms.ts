import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from 'react';
import type { FooterData, PublicEntry, PublicHomepage, PublicSite } from '@eyatra/shared';
import { isDemo } from './mode';

/**
 * Website content from the eYatra CMS (/api/cms). Only published content is
 * served, unless this browser holds a CMS preview session. Flight data never
 * comes from here.
 */

export class CmsError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function cmsGet<T>(path: string): Promise<T> {
  if (isDemo()) {
    const { demoCms } = await import('./cms-fallback');
    return demoCms<T>(path);
  }
  let res: Response;
  try {
    res = await fetch(`/api/cms${path}`, { credentials: 'include' });
  } catch {
    throw new CmsError(0, 'We could not reach eYatra.');
  }
  const json = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) throw new CmsError(res.status, json?.error?.message ?? 'Content unavailable');
  return json as T;
}

export const cms = {
  site: () => cmsGet<PublicSite>('/site'),
  homepage: () => cmsGet<PublicHomepage>('/homepage'),
  promotions: (placement: string) => cmsGet<{ promotions: PublicEntry<'promotion'>[] }>(`/promotions?placement=${placement}`),
  articles: (q: { category?: string; page?: number } = {}) =>
    cmsGet<{ total: number; page: number; pageSize: number; categories: string[]; articles: PublicEntry<'article'>[] }>(`/articles?${new URLSearchParams(Object.entries(q).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]))}`),
  article: (slug: string) => cmsGet<{ article: PublicEntry<'article'>; related: PublicEntry<'article'>[] }>(`/articles/${encodeURIComponent(slug)}`),
  page: (slug: string) => cmsGet<{ page: PublicEntry<'page'> }>(`/pages/${encodeURIComponent(slug)}`),
  startPreview: async (token: string) => {
    const r = await fetch('/api/cms/preview/session', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'eyatra' }, body: JSON.stringify({ token }) });
    if (!r.ok) throw new CmsError(r.status, (await r.json().catch(() => null))?.error?.message ?? 'Preview link is invalid');
  },
  endPreview: () => fetch('/api/cms/preview/session', { method: 'DELETE', credentials: 'include', headers: { 'X-Requested-With': 'eyatra' } }),
};

/** Fetch hook with loading/error state. */
export function useCms<T>(load: () => Promise<T>, deps: unknown[]): { data: T | null; error: CmsError | null; loading: boolean } {
  const [state, setState] = useState<{ data: T | null; error: CmsError | null; loading: boolean }>({ data: null, error: null, loading: true });
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    load()
      .then((data) => live && setState({ data, error: null, loading: false }))
      .catch((error) => live && setState({ data: null, error: error instanceof CmsError ? error : new CmsError(0, String(error)), loading: false }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

// ------------------------------------------------------------------ site context (nav, footer, SEO defaults)

interface SiteState {
  site: PublicSite | null;
  /** True when the CMS couldn't be reached and built-in defaults are shown. */
  offline: boolean;
}
const SiteCtx = createContext<SiteState>({ site: null, offline: false });

export function SiteProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SiteState>({ site: null, offline: false });
  useEffect(() => {
    cms
      .site()
      .then((site) => setState({ site, offline: false }))
      .catch(async () => {
        // Keep the site navigable if the CMS API is unreachable.
        const { fallbackSite } = await import('./cms-fallback');
        setState({ site: fallbackSite(), offline: true });
      });
  }, []);
  return createElement(SiteCtx.Provider, { value: state }, children);
}

export const useSite = () => useContext(SiteCtx);

/** Contact details from the CMS footer, with the legacy constants as a last resort. */
export function useContact(): Required<FooterData['contact']> {
  const { site } = useSite();
  const c = site?.footer?.contact ?? {};
  return {
    phoneDisplay: c.phoneDisplay || '',
    phoneHref: c.phoneHref || '',
    mobileDisplay: c.mobileDisplay || '',
    email: c.email || '',
    hours: c.hours || '',
  };
}

// ------------------------------------------------------------------ SEO

interface SeoInput {
  title?: string | null;
  description?: string | null;
  canonical?: string | null;
  ogTitle?: string | null;
  ogDescription?: string | null;
  ogImage?: string | null;
  index?: boolean;
  follow?: boolean;
}

function setMeta(attr: 'name' | 'property', key: string, value: string | null) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!value) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.content = value;
}

function setCanonical(href: string | null) {
  let el = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!href) return el?.remove();
  if (!el) {
    el = document.createElement('link');
    el.rel = 'canonical';
    document.head.appendChild(el);
  }
  el.href = new URL(href, window.location.origin).toString();
}

/** Apply CMS SEO metadata to the document (title, description, Open Graph, robots, canonical). */
export function useSeo(seo: SeoInput | null) {
  const { site } = useSite();
  const key = JSON.stringify(seo);
  useEffect(() => {
    if (!seo) return;
    const s = site?.settings;
    const template = s?.titleTemplate || '%s · eYatra';
    const title = seo.title ? (seo.title.includes(s?.siteName ?? 'eYatra') ? seo.title : template.replace('%s', seo.title)) : 'eYatra — Flights across Nepal';
    document.title = title;
    const desc = seo.description || s?.defaultDescription || null;
    setMeta('name', 'description', desc);
    setMeta('property', 'og:title', seo.ogTitle || title);
    setMeta('property', 'og:description', seo.ogDescription || desc);
    const img = seo.ogImage || s?.defaultOgImage?.url || null;
    setMeta('property', 'og:image', img ? new URL(img, window.location.origin).toString() : null);
    setMeta('property', 'og:type', 'website');
    setMeta('name', 'twitter:card', img ? 'summary_large_image' : 'summary');
    const robots = [seo.index === false ? 'noindex' : 'index', seo.follow === false ? 'nofollow' : 'follow'].join(', ');
    setMeta('name', 'robots', robots === 'index, follow' ? null : robots);
    setCanonical(seo.canonical || window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, site]);
}

/** Map an entry's CMS SEO fields onto useSeo input. */
export const seoOf = (title: string, data: { seo?: any; excerpt?: string; image?: { url: string } | null }) => ({
  title: data.seo?.title || title,
  description: data.seo?.description || data.excerpt || null,
  canonical: data.seo?.canonicalUrl || null,
  ogTitle: data.seo?.ogTitle || null,
  ogDescription: data.seo?.ogDescription || null,
  ogImage: data.seo?.ogImage?.url || data.image?.url || null,
  index: data.seo?.robotsIndex !== false,
  follow: data.seo?.robotsFollow !== false,
});
