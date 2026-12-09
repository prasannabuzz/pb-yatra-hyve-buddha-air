import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import supertest from 'supertest';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema } from '../../src/db/client';
import { hashPassword } from '../../src/modules/auth/auth';
import { bustCmsCache } from '../../src/modules/cms/cms-cache';
import { promoteScheduled, resetPromotionThrottle } from '../../src/modules/cms/cms-entries.service';
import { LAUNCH_CONTENT, ensureCmsSeed } from '../../src/modules/cms/cms-seed';
import { TYPE_SCHEMAS } from '../../src/modules/cms/cms-schemas';
import { createHarness, type Harness } from '../support/harness';

let h: Harness;
const mediaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyatra-media-'));
const PASSWORD = 'cms-password-1234';

type Agent = ReturnType<typeof supertest.agent>;
interface Client {
  agent: Agent;
  get: (u: string) => supertest.Test;
  post: (u: string, b?: object) => supertest.Test;
  patch: (u: string, b?: object) => supertest.Test;
  del: (u: string) => supertest.Test;
}

async function cmsUser(email: string, role: string): Promise<Client> {
  await h.db.insert(schema.cmsUsers).values({ email, fullName: `${role} user`, role, passwordHash: await hashPassword(PASSWORD) });
  const agent = supertest.agent(h.app);
  const r = await agent.post('/api/cms/admin/auth/login').set('X-Requested-With', 'eyatra').send({ email, password: PASSWORD });
  expect(r.status).toBe(200);
  return {
    agent,
    get: (u) => agent.get(`/api/cms/admin${u}`),
    post: (u, b = {}) => agent.post(`/api/cms/admin${u}`).set('X-Requested-With', 'eyatra').send(b),
    patch: (u, b = {}) => agent.patch(`/api/cms/admin${u}`).set('X-Requested-With', 'eyatra').send(b),
    del: (u) => agent.delete(`/api/cms/admin${u}`).set('X-Requested-With', 'eyatra'),
  };
}

const pub = (u: string) => supertest(h.app).get(`/api/cms${u}`);

let admin: Client, manager: Client, editor: Client, marketing: Client;

beforeAll(async () => {
  h = await createHarness({ MEDIA_STORAGE_DIR: mediaDir, CMS_CACHE_SECONDS: '30' });
  await ensureCmsSeed(h.db, h.env);
  await h.get('/api/airports'); // sync airports from the stub sector list
  admin = await cmsUser('super@cms.test', 'SUPER_ADMIN');
  manager = await cmsUser('manager@cms.test', 'CONTENT_MANAGER');
  editor = await cmsUser('editor@cms.test', 'CONTENT_EDITOR');
  marketing = await cmsUser('marketing@cms.test', 'MARKETING_MANAGER');
});

afterAll(async () => {
  await h.close();
  fs.rmSync(mediaDir, { recursive: true, force: true });
});

describe('launch content', () => {
  it('every seeded entry passes its own type schema', () => {
    for (const s of LAUNCH_CONTENT) expect(TYPE_SCHEMAS[s.type].safeParse(s.data).success, `${s.type}: ${s.title}`).toBe(true);
  });

  it('serves the homepage, navigation and footer that used to be hardcoded', async () => {
    const home = await pub('/homepage');
    expect(home.status).toBe(200);
    expect(home.body.preview).toBe(false);
    expect(home.body.hero.data.heading).toBe('Fly across Nepal,');
    expect(home.body.routes.length).toBe(8);
    expect(home.body.destinations.map((d: any) => d.data.airportCode)).toEqual(['PKR', 'BWA', 'BHR', 'BIR', 'TMI', 'JKR']);
    expect(home.body.features).toHaveLength(4);
    expect(home.body.articles).toHaveLength(4);
    expect(home.body.articles[0].data.body).toBe(''); // lists don't ship bodies
    const site = await pub('/site');
    expect(site.body.navigation.map((n: any) => n.label)).toContain('Manage booking');
    expect(site.body.footer.contact.email).toBe('support@eyatra.com.np');
    expect((await pub('/pages/faqs')).body.page.data.faqItems.length).toBe(6);
  });

  it('is idempotent', async () => {
    const before = await h.db.select().from(schema.cmsEntries);
    await ensureCmsSeed(h.db, h.env);
    expect((await h.db.select().from(schema.cmsEntries)).length).toBe(before.length);
  });
});

describe('authentication and separation from operations', () => {
  it('requires a CMS session and rejects an operations admin session', async () => {
    expect((await supertest(h.app).get('/api/cms/admin/entries')).status).toBe(401);
    await h.db.insert(schema.adminUsers).values({ email: 'ops@ops.test', fullName: 'Ops', role: 'SUPER_ADMIN', passwordHash: await hashPassword(PASSWORD) });
    const ops = supertest.agent(h.app);
    expect((await ops.post('/api/admin/auth/login').set('X-Requested-With', 'eyatra').send({ email: 'ops@ops.test', password: PASSWORD })).status).toBe(200);
    expect((await ops.get('/api/cms/admin/entries')).status).toBe(401);
    // …and a CMS session can't reach operations.
    expect((await admin.agent.get('/api/admin/dashboard')).status).toBe(401);
  });

  it('locks the account after repeated failures and audits it', async () => {
    const a = supertest(h.app);
    for (let i = 0; i < 5; i++) await a.post('/api/cms/admin/auth/login').set('X-Requested-With', 'eyatra').send({ email: 'marketing@cms.test', password: 'wrong-password' });
    const r = await a.post('/api/cms/admin/auth/login').set('X-Requested-With', 'eyatra').send({ email: 'marketing@cms.test', password: PASSWORD });
    expect(r.status).toBe(401);
    expect(r.body.error.message).toMatch(/locked/);
    await h.db.update(schema.cmsUsers).set({ failedLogins: 0, lockedUntil: null }).where(eq(schema.cmsUsers.email, 'marketing@cms.test'));
  });

  it('needs the CSRF header on writes', async () => {
    expect((await admin.agent.post('/api/cms/admin/entries').send({ type: 'banner' })).status).toBe(403);
  });
});

describe('publishing workflow', () => {
  let bannerId: string;

  it('drafts are never public; publishing makes them appear; unpublishing removes them', async () => {
    const c = await marketing.post('/entries', { type: 'banner', title: 'Monsoon getaways', data: { description: 'Lakes and green hills', ctaLabel: 'Explore', ctaHref: '/inspiration' } });
    expect(c.status).toBe(201);
    bannerId = c.body.entry.id;
    expect(c.body.entry.status).toBe('DRAFT');
    expect((await pub('/banners')).body.banners).toHaveLength(0);

    // Marketing can't publish by default; approval is required.
    expect((await marketing.post(`/entries/${bannerId}/publish`)).status).toBe(403);
    expect((await marketing.post(`/entries/${bannerId}/submit`)).body.entry.status).toBe('IN_REVIEW');
    expect((await manager.post(`/entries/${bannerId}/approve`)).status).toBe(403);
    expect((await admin.post(`/entries/${bannerId}/reject`, {})).status).toBe(400); // needs a note
    expect((await admin.post(`/entries/${bannerId}/approve`)).body.entry.status).toBe('APPROVED');
    const p = await admin.post(`/entries/${bannerId}/publish`);
    expect(p.body.entry.status).toBe('PUBLISHED');
    expect(p.body.entry.liveState).toBe('live');

    const live = await pub('/banners');
    expect(live.body.banners.map((b: any) => b.title)).toEqual(['Monsoon getaways']);

    // Editing a live entry keeps the live copy until republished.
    const e = await marketing.patch(`/entries/${bannerId}`, { title: 'Monsoon getaways 2027', version: p.body.entry.version });
    expect(e.body.entry.status).toBe('DRAFT');
    expect(e.body.entry.hasUnpublishedChanges).toBe(true);
    expect((await pub('/banners')).body.banners[0].title).toBe('Monsoon getaways');

    expect((await admin.post(`/entries/${bannerId}/unpublish`)).body.entry.status).toBe('DRAFT');
    expect((await pub('/banners')).body.banners).toHaveLength(0);
  });

  it('rejects stale saves (optimistic locking)', async () => {
    const cur = (await admin.get(`/entries/${bannerId}`)).body.entry;
    expect((await admin.patch(`/entries/${bannerId}`, { title: 'Alpha banner', version: cur.version })).status).toBe(200);
    expect((await admin.patch(`/entries/${bannerId}`, { title: 'Bravo banner', version: cur.version })).status).toBe(409);
  });

  it('keeps a version history and restores an old version as a draft', async () => {
    const v = await admin.get(`/entries/${bannerId}/versions`);
    expect(v.body.versions.map((x: any) => x.action)).toEqual(expect.arrayContaining(['CREATE', 'SUBMIT', 'APPROVE', 'PUBLISH', 'SAVE', 'UNPUBLISH']));
    const first = v.body.versions.find((x: any) => x.action === 'CREATE');
    const r = await admin.post(`/entries/${bannerId}/restore`, { versionId: first.id });
    expect(r.body.entry.title).toBe('Monsoon getaways');
    expect(r.body.entry.status).toBe('DRAFT');
  });

  it('respects display windows and the active switch', async () => {
    const c = await admin.post('/entries', { type: 'banner', title: 'Future banner', data: {}, startsAt: new Date(Date.now() + 86400_000).toISOString() });
    await admin.post(`/entries/${c.body.entry.id}/publish`);
    expect((await pub('/banners')).body.banners.find((b: any) => b.title === 'Future banner')).toBeUndefined();
    const ended = await admin.post('/entries', { type: 'banner', title: 'Live banner', data: {} });
    const pubd = await admin.post(`/entries/${ended.body.entry.id}/publish`);
    expect((await pub('/banners')).body.banners.map((b: any) => b.title)).toContain('Live banner');
    await marketing.patch(`/entries/${ended.body.entry.id}`, { isActive: false, version: pubd.body.entry.version });
    expect((await pub('/banners')).body.banners.map((b: any) => b.title)).not.toContain('Live banner');
  });

  it('publishes scheduled content when its time comes', async () => {
    const c = await admin.post('/entries', { type: 'feature', title: 'Night flights', data: { icon: 'Clock', description: 'Soon' } });
    const at = new Date(Date.now() + 120_000).toISOString();
    expect((await admin.post(`/entries/${c.body.entry.id}/schedule`, { scheduledAt: new Date(Date.now() - 1000).toISOString() })).status).toBe(400);
    const s = await admin.post(`/entries/${c.body.entry.id}/schedule`, { scheduledAt: at });
    expect(s.body.entry.status).toBe('SCHEDULED');
    expect((await pub('/features')).body.features.map((f: any) => f.title)).not.toContain('Night flights');
    expect(await promoteScheduled(new Date(Date.now() + 121_000))).toBe(1);
    expect((await pub('/features')).body.features.map((f: any) => f.title)).toContain('Night flights');
    resetPromotionThrottle();
  });
});

describe('permissions', () => {
  it('limits roles to their sections and editors to their own content', async () => {
    expect((await marketing.post('/entries', { type: 'page', title: 'Marketing page', data: { body: '<p>x</p>' } })).status).toBe(403);
    expect((await editor.post('/entries', { type: 'banner', title: 'Editor banner', data: {} })).status).toBe(403);
    const mine = await editor.post('/entries', { type: 'page', title: 'Baggage guide', data: { body: '<p>Bags</p>' } });
    expect(mine.status).toBe(201);
    expect(mine.body.entry.slug).toBe('baggage-guide');
    const about = (await editor.get('/entries?type=page')).body.entries.find((e: any) => e.slug === 'about-us');
    expect(about.canEdit).toBe(false);
    expect((await editor.patch(`/entries/${about.id}`, { title: 'Hacked' })).status).toBe(403);
    expect((await editor.get('/users')).status).toBe(403);
    expect((await editor.get('/activity')).status).toBe(403);
  });

  it('lets a Super Admin change the permission matrix', async () => {
    const m = (await admin.get('/permissions')).body.matrix;
    m.MARKETING_MANAGER.capabilities.push('publish');
    expect((await admin.patch('/permissions', { matrix: m })).status).toBe(200);
    const c = await marketing.post('/entries', { type: 'promotion', title: 'Visit Lumbini', data: { placement: 'HOME_SECTION', description: 'Plan a pilgrimage' } });
    // Can publish now, but approval is still required for non-approvers.
    expect((await marketing.post(`/entries/${c.body.entry.id}/publish`)).status).toBe(403);
    await marketing.post(`/entries/${c.body.entry.id}/submit`);
    await admin.post(`/entries/${c.body.entry.id}/approve`);
    expect((await marketing.post(`/entries/${c.body.entry.id}/publish`)).status).toBe(200);
    // Super Admin can never be locked out by the matrix.
    m.SUPER_ADMIN = { areas: [], capabilities: [], ownOnly: true };
    const r = await admin.patch('/permissions', { matrix: m });
    expect(r.body.matrix.SUPER_ADMIN.capabilities).toContain('users');
  });
});

describe('content guardrails', () => {
  it('validates airport codes against the airline network', async () => {
    const bad = await manager.post('/entries', { type: 'route', title: 'Fake', data: { origin: 'KTM', destination: 'XYZ' } });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/XYZ/);
    expect((await manager.post('/entries', { type: 'route', title: 'KTM–KEP', data: { origin: 'KTM', destination: 'KEP' } })).status).toBe(201);
  });

  it('blocks discount claims unless pricing is confirmed', async () => {
    const c = await admin.post('/entries', { type: 'promotion', title: '20% off Pokhara', data: { placement: 'HOME_STRIP' } });
    const r = await admin.post(`/entries/${c.body.entry.id}/publish`);
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/discount/);
  });

  it('refuses operational and unsafe links', async () => {
    const nav = (await admin.get('/singletons/navigation')).body.entry;
    for (const href of ['/api/admin/users', '/checkout', '/login', 'javascript:alert(1)']) {
      const r = await admin.patch(`/entries/${nav.id}`, { data: { items: [{ id: 'x', label: 'X', kind: 'internal', href, enabled: true }] } });
      expect(r.status, href).toBe(400);
    }
    expect((await admin.patch(`/entries/${nav.id}`, { data: { items: [{ id: 'x', label: 'X', kind: 'external', href: 'http://insecure.example' , enabled: true }] } })).status).toBe(400);
    expect((await admin.post('/entries', { type: 'banner', title: 'Bad CTA', data: { ctaHref: '//evil.example' } })).status).toBe(400);
  });

  it('sanitises rich text and reserves booking-site URLs', async () => {
    const r = await admin.post('/entries', {
      type: 'page',
      title: 'Safety',
      data: { body: '<h1>Title</h1><p onclick="x()">Hi<script>alert(1)</script></p><a href="javascript:alert(1)">x</a><a href="https://ok.example" target="_blank">ok</a><img src="http://insecure/img.png"><iframe src="https://x"></iframe>' },
    });
    const body = r.body.entry.data.body as string;
    expect(body).not.toMatch(/script|onclick|javascript|iframe|<h1|http:\/\/insecure/);
    expect(body).toContain('<h2>Title</h2>');
    expect(body).toContain('rel="noopener noreferrer"');
    expect((await admin.post('/entries', { type: 'page', title: 'Checkout', slug: 'checkout', data: { body: '' } })).status).toBe(400);
    expect((await admin.post('/entries', { type: 'page', title: 'About again', slug: 'about-us', data: { body: '' } })).status).toBe(409);
  });
});

describe('preview', () => {
  it('shows drafts only with a valid preview session, never cached', async () => {
    const d = await admin.post('/entries', { type: 'article', title: 'Draft guide to Janakpur', data: { body: '<p>Mithila art</p>', category: 'Destination Guides' } });
    const slug = d.body.entry.slug;
    expect((await pub(`/articles/${slug}`)).status).toBe(404);
    const t = await admin.post('/preview/token', { path: `/inspiration/${slug}` });
    expect(t.body.url).toContain('/cms-preview?token=');
    const visitor = supertest.agent(h.app);
    expect((await visitor.post('/api/cms/preview/session').set('X-Requested-With', 'eyatra').send({ token: 'not-a-real-token-at-all' })).status).toBe(401);
    expect((await visitor.post('/api/cms/preview/session').set('X-Requested-With', 'eyatra').send({ token: t.body.token })).status).toBe(200);
    const r = await visitor.get(`/api/cms/articles/${slug}`);
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body.article.data.body).toContain('Mithila');
    expect((await visitor.get('/api/cms/homepage')).body.preview).toBe(true);
    // Everyone else still gets the published site.
    expect((await pub(`/articles/${slug}`)).status).toBe(404);
    await visitor.delete('/api/cms/preview/session').set('X-Requested-With', 'eyatra');
    expect((await visitor.get(`/api/cms/articles/${slug}`)).status).toBe(404);
  });
});

describe('media library', () => {
  let mediaId: string;

  it('uploads, optimises and serves images; refuses non-images', async () => {
    const png = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: '#0B5D5B' } }).png().toBuffer();
    const r = await admin.agent.post('/api/cms/admin/media?alt=Teal%20sky&folder=banners').set('X-Requested-With', 'eyatra').set('X-File-Name', 'sky.png').set('Content-Type', 'image/png').send(png);
    expect(r.status).toBe(201);
    mediaId = r.body.media.id;
    expect(r.body.media.width).toBe(2000);
    expect(r.body.media.variants.map((v: any) => v.width)).toEqual([480, 960, 1600]);
    expect(r.body.media.srcset).toMatch(/480w.*960w.*1600w.*2000w/);
    const file = await supertest(h.app).get(r.body.media.url);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('image/webp');
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect((await admin.agent.post('/api/cms/admin/media').set('X-Requested-With', 'eyatra').set('Content-Type', 'image/svg+xml').send(svg)).status).toBe(400);
    expect((await editor.agent.get('/api/cms/admin/media')).status).toBe(200);
  });

  it('resolves images in public content and refuses to delete media in use', async () => {
    const c = await admin.post('/entries', { type: 'banner', title: 'With image', data: { desktopImageId: mediaId } });
    await admin.post(`/entries/${c.body.entry.id}/publish`);
    const b = (await pub('/banners')).body.banners.find((x: any) => x.title === 'With image');
    expect(b.data.desktopImage.alt).toBe('Teal sky');
    expect(b.data.desktopImageId).toBeUndefined();
    expect((await admin.del(`/media/${mediaId}`)).status).toBe(409);
    await admin.del(`/entries/${c.body.entry.id}`);
    expect((await admin.del(`/media/${mediaId}`)).status).toBe(200);
  });
});

describe('caching, SEO and audit', () => {
  it('serves ETags and busts the cache on publish', async () => {
    bustCmsCache();
    const a = await pub('/routes');
    expect(a.headers.etag).toBeTruthy();
    expect(a.headers['cache-control']).toMatch(/public, max-age=30/);
    expect((await pub('/routes').set('If-None-Match', a.headers.etag)).status).toBe(304);
    const route = (await manager.get('/entries?type=route')).body.entries.find((e: any) => e.title === 'KTM–KEP');
    await admin.post(`/entries/${route.id}/publish`);
    const b = await pub('/routes');
    expect(b.headers.etag).not.toBe(a.headers.etag);
    expect(b.body.routes.map((r: any) => r.title)).toContain('KTM–KEP');
  });

  it('builds a sitemap from published, indexable content', async () => {
    const r = await supertest(h.app).get('/api/cms/sitemap.xml');
    expect(r.headers['content-type']).toMatch(/xml/);
    expect(r.text).toContain('/about-us</loc>');
    expect(r.text).toContain('/inspiration/sunrise-over-the-annapurnas</loc>');
    expect(r.text).not.toContain('draft-guide-to-janakpur');
  });

  it('lets SEO editors change SEO fields only', async () => {
    const item = (await marketing.get('/seo')).body.items.find((i: any) => i.slug === 'about-us');
    expect(item.canEditSeo).toBe(true);
    const ok = await marketing.patch(`/seo/${item.id}`, { seo: { ...item.seo, title: 'About eYatra — Nepal flights' }, version: item.version });
    expect(ok.status).toBe(200);
    expect(ok.body.entry.data.seo.title).toBe('About eYatra — Nepal flights');
    expect((await marketing.patch(`/entries/${item.id}`, { data: { ...item.data, body: '<p>changed</p>' } })).status).toBe(403);
  });

  it('records CMS activity', async () => {
    const r = await admin.get('/activity?action=entry.publish');
    expect(r.body.total).toBeGreaterThan(3);
    expect(r.body.activity[0].actorName).toBeTruthy();
    const d = await admin.get('/dashboard');
    expect(d.body.totals.publishedPages).toBeGreaterThanOrEqual(7);
    expect(d.body.activity.length).toBeGreaterThan(0);
  });
});
