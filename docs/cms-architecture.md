# eYatra CMS — technical plan and architecture

## 1. What was already there (Phase 1 findings)

| Area | Finding |
|---|---|
| Monorepo | npm workspaces: `apps/api` (Express 5 + Drizzle + Postgres/PGlite), `apps/web` (customer, React 19 + Vite + Tailwind v4), `apps/admin` (operations console), `packages/shared` (types), `packages/ui` (tokens, `Logo`, `StatusPill`) |
| Auth | bcrypt + JWT in httpOnly cookies. Customer `ey_session` (lax), admin `ey_admin` (strict). Admin RBAC `SUPER_ADMIN/OPERATIONS/FINANCE/SUPPORT`, lockout after 5 failures, `audit_logs` table |
| CSRF | `X-Requested-With: eyatra` header on every state-changing request + CORS allow-list |
| API style | `asyncHandler` + zod `parse`, `AppError(code)` → `{ error: { code, message } }` |
| Jobs | In-process interval worker (`modules/jobs/reconciliation.job.ts`) |
| Deploy | docker-compose: Postgres, migrate, API, nginx serving web (:8080) and admin (:8081) |
| Customer content | **All marketing content was hardcoded**: hero copy (`pages/Home.tsx`), popular routes/destinations/inspiration (`lib/destinations.ts`), "why eYatra", trust strip, support block, header nav and footer (`components/Layout.tsx`), contact details (`lib/brand.ts`), FAQ/about/terms/privacy snippets (`pages/Misc.tsx`) |
| Dynamic data | Only airline/booking data: `/api/meta`, `/api/airports` (synced from the Buddha Air sectors API), search, bookings, payments |

## 2. Architecture decisions

1. **Third app, same backend.** `apps/cms` is a separate React/Vite SPA (dev :5175, served under `/cms`), with its own login, sidebar, roles and deployment target (nginx :8082). It talks to the existing API — no second server and no second database.
2. **Separate CMS identity.** New `cms_users` table and `ey_cms` cookie (JWT `kind: 'cms'`). Operations staff and marketing staff never share a session: a CMS login cannot call `/api/admin/*`, and an operations login cannot call `/api/cms/admin/*`. Same mechanisms as admin (bcrypt, lockout, strict SameSite cookie, audit).
3. **One generic content model.** Every content item is a row in `cms_entries` (`type`, `slug`, `title`, `status`, `data` = working copy, `published_data` = live snapshot, schedule and display-window columns). Each type has a zod schema in `packages/shared/src/cms.ts`, shared by API validation, CMS forms and the customer renderer. This gives one workflow, one version history and one preview mechanism for all ten types.
   - Types: `hero`, `banner`, `destination`, `route`, `article`, `feature`, `page`, `promotion`; singletons `homepage`, `navigation`, `footer`.
4. **Working copy vs live copy.** Editing never touches the live site. Publishing copies `data` → `published_data`. Public endpoints read **only** `published_data`, and only when the entry isn't deleted/archived and is inside its `starts_at`/`ends_at` window.
5. **Workflow.** `DRAFT → IN_REVIEW → APPROVED → PUBLISHED`, plus `SCHEDULED` and `ARCHIVED`. With "require approval" on (default), publishing needs `APPROVED` unless the user holds the `approve` permission. Scheduled entries are promoted by the job worker and lazily on public reads (throttled), so they appear on time even between job ticks.
6. **Permissions are data.** Role → permission matrix stored in `cms_settings` (`permissions`), editable by Super Admin. Defaults follow the brief (Super Admin all; Content Manager homepage/pages/destinations/routes/features/navigation/footer + submit; Content Editor create/edit own or assigned + submit; Marketing Manager banners/promotions/articles/SEO). Publish/approve default to Super Admin only.
7. **Versions and audit.** Each save/transition writes `cms_entry_versions`; any version can be restored as a new draft. Every CMS action writes `audit_logs` with `actor_type='cms'`.
8. **Media.** Files on disk (`MEDIA_STORAGE_DIR`, default `.data/media`) behind an `IMediaStorage` interface (S3-compatible driver can be added without touching callers). Metadata in `cms_media`. Uploads are raw binary (no multipart parser), validated by magic bytes (JPEG/PNG/WebP/GIF; SVG refused), max 10 MB, re-encoded by `sharp` (EXIF stripped) into WebP variants at 480/960/1600 px for `srcset`. Delete refuses media that's still referenced.
9. **Sanitisation.** Rich text is sanitised with `sanitize-html` (allow-list of tags/attributes, `https:`/`mailto:`/`tel:`/relative links only, `rel=noopener` added) on save and again on publish.
10. **Guardrails.** Routes and destination codes must exist in the synced `airports` table; public output additionally drops any whose airport is no longer active. Fares are never stored in CMS. Promotions mentioning discounts/coupons/cashback can't be published unless the editor confirms a real pricing integration supports it. Navigation links can't target `/api`, auth, checkout, booking or payment routes, `javascript:` or plain `http:`.
11. **Caching.** Public responses are cached in-process (30 s TTL, busted on every publish/unpublish/promotion) and sent with `Cache-Control: public, max-age=30, stale-while-revalidate=120` + ETag. Preview requests are `no-store`. With several API instances, the TTL bounds staleness to 30 s.
12. **Preview.** CMS asks the API for a signed preview token (JWT, 30 min, `kind: 'cms-preview'`). The CMS opens the customer site at `/cms-preview?token=…`; the customer app exchanges it for an httpOnly `ey_cms_preview` cookie and drops the token from the URL. While that cookie is valid, `/api/cms/*` serves working copies, marked `preview: true`, never cached. The customer site shows a "Preview mode" bar with Exit. The CMS preview screen frames the customer site at desktop/tablet/mobile widths.

## 3. API surface

Public (customer app, `GET` only, published content only):

| Endpoint | Returns |
|---|---|
| `GET /api/cms/site` | navigation, footer, global SEO defaults, active `SITE_BANNER` promotions |
| `GET /api/cms/homepage` | section config, hero, banners, destinations, routes, latest articles, features, `HOME_*` promotions |
| `GET /api/cms/banners` · `/destinations` · `/routes` · `/features` · `/promotions?placement=` | lists |
| `GET /api/cms/articles?category=&page=` · `/articles/:slug` | travel inspiration |
| `GET /api/cms/pages/:slug` | static page |
| `GET /api/cms/navigation` · `/footer` | singletons |
| `GET /api/cms/media/file/:key` | optimised image bytes (immutable cache) |
| `GET /sitemap.xml` (via `/api/cms/sitemap.xml`) | published pages and articles |
| `POST /api/cms/preview/session` · `DELETE /api/cms/preview/session` | enter/exit preview |

Management (`/api/cms/admin/*`, CMS session + permission checks): auth, dashboard, entries CRUD + `submit/approve/reject/publish/schedule/unpublish/archive/restore`, versions, media, airports lookup, SEO overview, users, permissions, settings, activity, preview token.

## 4. Phases delivered

1. Analysis (this document).
2. Foundation: migration `0002_cms`, CMS auth/roles, `apps/cms` shell and navigation.
3. Modules: homepage sections, hero, banners, destinations, routes, articles, features, pages (WYSIWYG), promotions, media, navigation, footer, SEO.
4. Workflow: drafts, review, approval, scheduling, publish/unpublish/archive, versions.
5. Customer integration: CMS-driven home, header, footer, help FAQ, contact details, new `/inspiration`, `/inspiration/:slug` and `/:slug` static pages, document SEO tags, sitemap, preview mode. Booking and search code untouched.
6. Tests: `apps/api/test/integration/cms.test.ts`.

Seed: on first boot the API inserts the content that used to be hardcoded as **published** entries, so the live site looks the same on day one and every block is now editable.

## 5. Running it

```bash
npm run dev            # API :4000, web :5173, admin :5174, CMS :5175/cms
npm run dev:cms        # CMS only
```

Sign in at http://localhost:5175/cms with `CMS_BOOTSTRAP_EMAIL` / `CMS_BOOTSTRAP_PASSWORD` from `apps/api/.env`. Add more users under **Users & permissions**.

Production: `docker compose up` serves the CMS on :8082 under `/cms`. Before going live, edit `deploy/nginx.conf`:
- customer server `frame-ancestors https://cms.example.com` → your CMS origin (lets the preview screen frame the site);
- CMS server `frame-src https://www.example.com` → your customer origin;
- set `PUBLIC_CMS_URL`, `CMS_JWT_SECRET` (required in production) and, in **CMS settings**, the customer site address.
Uploads go to the `media` volume (`MEDIA_STORAGE_DIR`). To use object storage, implement `IMediaStorage` in `apps/api/src/modules/cms/cms-media.ts`.

## 6. Everyday use (for content staff)

| Task | Where |
|---|---|
| Change the homepage headline, images, CTA | Homepage → Hero section |
| Show/hide or reorder homepage sections, edit their headings | Homepage → Sections (then Publish) |
| Run a seasonal banner | Banners → New banner, set **Show from / Show until** |
| Announcement bar or campaign | Promotions (choose where it appears) |
| Destination and route cards | Popular destinations / Popular routes (airports come from the airline network) |
| Articles | Travel inspiration (shown at `/inspiration`) |
| About, Contact, FAQs, policies | Pages (FAQs also feed the Help centre) |
| Header menu / footer / contact numbers | Navigation · Footer |
| Search titles & descriptions | SEO |

Workflow: **Save draft** never changes the live site. **Submit for review** → a reviewer **Approves** → a publisher **Publishes now** or **Schedules**. Editing live content keeps the live copy until you publish again. **Preview on site** shows your drafts on the real customer site (desktop, tablet, mobile) without exposing them to visitors. Every change is in **History** and **Activity logs**; any version can be restored as a draft.

Display settings (Active, order, show-from/until) apply immediately because they only show, hide or reorder already-published content.

## 7. Known limits and follow-ups

- **Legal copy:** the Terms, Privacy, Cancellation and Refund pages were seeded from the one-line statements the site already made. Have them reviewed before launch.
- **Contact details** are still the placeholders the site used before (`01-5970000`, `support@eyatra.com.np`); update them in CMS → Footer.
- **SEO for crawlers that don't run JavaScript:** metadata is applied client-side (the customer app is a SPA). Google renders JS; for social-card scrapers, add server-side rendering or a prerender step.
- **Multi-instance caching:** each API instance caches public content for `CMS_CACHE_SECONDS` (30 s); publishing clears it instantly on the instance that handled the request.
- **Media URLs** are random and unguessable but not access-controlled, so an image uploaded for a draft is reachable if someone has its URL (same as most CMSs).
- **Dashboard counts** include live destinations/routes whose airport later left the airline network; the public site hides those automatically.
