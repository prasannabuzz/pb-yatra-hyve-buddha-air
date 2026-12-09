import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { ARTICLE_CATEGORIES, PROMOTION_PLACEMENTS } from '@eyatra/shared';
import { limiter } from '../core/rate-limit';
import { AppError } from '../core/errors';
import { asyncHandler, parse } from '../core/http';
import { CMS_PREVIEW_COOKIE, isPreviewRequest, verifyPreviewToken } from '../modules/cms/cms-auth';
import { cached } from '../modules/cms/cms-cache';
import { promoteScheduledIfDue } from '../modules/cms/cms-entries.service';
import { mediaStorage } from '../modules/cms/cms-media';
import { publicArticle, publicArticles, publicHomepage, publicList, publicPage, publicPromotions, publicSite, sitemapXml } from '../modules/cms/cms-public';
import { getSiteSettings } from '../modules/cms/cms-entries.service';

const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(120);

/**
 * Public, read-only content for the customer app. Only published snapshots,
 * unless the request carries a valid preview cookie (then working copies, no-store).
 */
async function send<T>(req: Request, res: Response, key: string, load: (preview: boolean) => Promise<T>) {
  await promoteScheduledIfDue();
  const preview = await isPreviewRequest(req);
  res.vary('Cookie');
  if (preview) {
    res.set('Cache-Control', 'no-store');
    return res.json(await load(true));
  }
  const { body, etag } = await cached(key, () => load(false));
  const ttl = req.ctx.env.CMS_CACHE_SECONDS;
  res.set('Cache-Control', `public, max-age=${ttl}, stale-while-revalidate=${ttl * 4}`);
  res.set('ETag', etag);
  if (req.get('if-none-match') === etag) return res.status(304).end();
  res.json(body);
}

export function cmsPublicRoutes(): Router {
  const r = Router();

  r.get('/site', asyncHandler((req, res) => send(req, res, 'site', (p) => publicSite(p))));
  r.get('/homepage', asyncHandler((req, res) => send(req, res, 'homepage', (p) => publicHomepage(p))));
  r.get('/banners', asyncHandler((req, res) => send(req, res, 'banners', async (p) => ({ banners: await publicList('banner', p) }))));
  r.get('/destinations', asyncHandler((req, res) => send(req, res, 'destinations', async (p) => ({ destinations: await publicList('destination', p) }))));
  r.get('/routes', asyncHandler((req, res) => send(req, res, 'routes', async (p) => ({ routes: await publicList('route', p) }))));
  r.get('/features', asyncHandler((req, res) => send(req, res, 'features', async (p) => ({ features: await publicList('feature', p) }))));
  r.get('/navigation', asyncHandler((req, res) => send(req, res, 'navigation', async (p) => ({ items: (await publicSite(p)).navigation }))));
  r.get('/footer', asyncHandler((req, res) => send(req, res, 'footer', async (p) => ({ footer: (await publicSite(p)).footer }))));
  r.get(
    '/promotions',
    asyncHandler((req, res) => {
      const placement = parse(z.enum(PROMOTION_PLACEMENTS).optional(), req.query.placement);
      return send(req, res, `promotions:${placement ?? '*'}`, async (p) => ({ promotions: await publicPromotions(p, placement) }));
    }),
  );
  r.get(
    '/articles',
    asyncHandler((req, res) => {
      const q = parse(z.object({ category: z.enum(ARTICLE_CATEGORIES).optional(), page: z.coerce.number().int().min(1).max(500).default(1) }), req.query);
      return send(req, res, `articles:${q.category ?? '*'}:${q.page}`, (p) => publicArticles(p, q));
    }),
  );
  r.get(
    '/articles/:slug',
    asyncHandler((req, res) => {
      const s = parse(slug, req.params.slug);
      return send(req, res, `article:${s}`, (p) => publicArticle(s, p));
    }),
  );
  r.get(
    '/pages/:slug',
    asyncHandler((req, res) => {
      const s = parse(slug, req.params.slug);
      return send(req, res, `page:${s}`, async (p) => ({ page: await publicPage(s, p) }));
    }),
  );

  r.get(
    '/sitemap.xml',
    asyncHandler(async (req, res) => {
      const base = (await getSiteSettings()).customerSiteUrl || req.ctx.env.PUBLIC_WEB_URL;
      const { body } = await cached('sitemap', () => sitemapXml(base));
      res.type('application/xml').set('Cache-Control', 'public, max-age=300').send(body);
    }),
  );

  // Optimised image files. Keys are random and content-addressed per upload, so cache forever.
  r.get(
    '/media/file/*key',
    asyncHandler(async (req, res) => {
      const parts = (req.params as unknown as { key: string[] }).key;
      const key = Array.isArray(parts) ? parts.join('/') : String(parts);
      if (!/^\d{4}-\d{2}\/[0-9a-f-]{36}\/(original|w\d{3,4})\.webp$/.test(key)) throw new AppError('NOT_FOUND', 'Not found');
      const bytes = await mediaStorage().get(key);
      if (!bytes) throw new AppError('NOT_FOUND', 'Not found');
      res.set('Cache-Control', 'public, max-age=31536000, immutable');
      res.set('X-Content-Type-Options', 'nosniff');
      res.type('image/webp').send(bytes);
    }),
  );

  // ---------------- preview session (customer origin)
  const previewLimiter = limiter(15 * 60_000, 60);
  r.post(
    '/preview/session',
    previewLimiter,
    asyncHandler(async (req, res) => {
      const token = parse(z.object({ token: z.string().min(20).max(2000) }), req.body).token;
      if (!verifyPreviewToken(req.ctx, token)) throw new AppError('UNAUTHORIZED', 'This preview link has expired. Open the preview again from the CMS.');
      res.cookie(CMS_PREVIEW_COOKIE, token, { httpOnly: true, secure: req.ctx.env.COOKIE_SECURE, sameSite: 'lax', maxAge: 30 * 60_000, path: '/api/cms' });
      res.json({ preview: true });
    }),
  );
  r.delete('/preview/session', (req, res) => {
    res.clearCookie(CMS_PREVIEW_COOKIE, { path: '/api/cms' });
    res.json({ preview: false });
  });
  r.get(
    '/preview/status',
    asyncHandler(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      res.json({ preview: await isPreviewRequest(req) });
    }),
  );

  return r;
}
