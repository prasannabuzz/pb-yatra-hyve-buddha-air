# eYatra

Flight distribution and booking platform for Nepal. Buddha Air (Reservation API V2) is the first airline; the core never depends on airline-specific code, so more airlines plug in as new `IAirlineProvider` implementations.

| App | Path | Dev URL |
|---|---|---|
| API (Express + PostgreSQL) | `apps/api` | http://localhost:4000 |
| Customer booking site | `apps/web` | http://localhost:5173 |
| Admin / operations | `apps/admin` | http://localhost:5174 |
| CMS (website content) | `apps/cms` | http://localhost:5175/cms |
| Shared types & state machine | `packages/shared` | — |

**Design preview:** with `npm run dev:web` running, open http://localhost:5173/design-preview to explore the redesigned customer app and admin console on isolated demo data. See [Redesign & design preview](docs/redesign-and-design-preview.md).

**CMS:** marketing and content staff manage the customer site's homepage, banners, promotions, destinations, routes, travel articles, static pages, navigation, footer and SEO at http://localhost:5175/cms, with draft → review → approve → publish/schedule, version history and secure preview. See [CMS architecture & guide](docs/cms-architecture.md).

Docs: [CMS](docs/cms-architecture.md) · [API analysis](docs/buddha-air-api-analysis.md) · [Architecture](docs/system-architecture.md) · [Booking workflow](docs/booking-workflow.md) · [Deployment](docs/deployment.md)

## Quick start (local, no credentials needed)

Requires Node 20+.

```bash
npm install
```

```bash
cp apps/api/.env.example apps/api/.env
```

For a fully local run, set these in `apps/api/.env`. They use the **Buddha Air stub**, a test double whose flights are not real, plus the simulated payment gateway:

```
BUDDHA_AIR_ENV=stub
BUDDHA_AIR_BASE_URL=http://127.0.0.1:4010
BUDDHA_AIR_USERNAME=stub-user
BUDDHA_AIR_PASSWORD=stub-pass
BUDDHA_AIR_AGENCY_ID=stub
DEV_PAYMENT_GATEWAY_ENABLED=true
ADMIN_BOOTSTRAP_EMAIL=admin@eyatra.local
ADMIN_BOOTSTRAP_PASSWORD=<choose 12+ chars>
# CMS Super Admin (separate login from Operations). Falls back to ADMIN_BOOTSTRAP_* if unset.
CMS_BOOTSTRAP_EMAIL=cms@eyatra.local
CMS_BOOTSTRAP_PASSWORD=<choose 12+ chars>
```

Run the seed **before** starting the API: the embedded dev database is single-process. (With the embedded database the API also creates the CMS Super Admin itself on boot.)

```bash
npm run db:seed -w @eyatra/api
```

```bash
npm run stub:buddha -w @eyatra/api
```

```bash
npm run dev
```

The site shows a "Test environment" banner whenever the airline isn't in production mode.

To use the real Buddha Air sandbox, set `BUDDHA_AIR_ENV=sandbox` and the base URL and credentials from your account manager, and don't run the stub. Without them, search returns a clear "not configured" error and never shows made-up flights.

## Tests

```bash
npm test
```

93 tests (unit plus HTTP/DB integration), including 24 for the CMS: role separation from Operations, permission matrix, draft/review/approve/publish/schedule/unpublish, display windows, optimistic locking, version restore, airport validation, discount-claim guard, unsafe link and HTML sanitisation, preview sessions, media upload/optimisation/in-use protection, ETag caching and sitemap. They cover Net Fare maths from the vendor examples, response mapping, masking, the state machine, the full search → hold → pay → ticket → e-ticket flow, round trips, fare changes, idempotency, duplicate payment and double-issue prevention, issue timeouts reconciled via Transaction Lookup, invalid responses, hold expiry, cancellations, eSewa signature and server-side verification, admin RBAC, lockout and log masking, the admin customers/reports/list endpoints, PNR lookup, and password reset codes (single use, expiry, attempt lockout).

Live sandbox tests (opt-in, read-only, never issue tickets):

```bash
npm run test:integration:sandbox -w @eyatra/api
```

## What is and isn't supported by the Buddha Air API

Supported and implemented: sectors, one-way and round-trip search, hold, ticket issuance, transaction lookup, flight status, invoice download.

**Not in the API, handled by eYatra:** fare revalidation (re-search before hold), e-ticket PDF (generated from airline-confirmed data), payment collection (eSewa/Khalti), cancellation and refunds (request → operations → finance, tracked in admin).

**Not possible online:** infants (the API has no infant field).

Response formats are undocumented. See `docs/buddha-air-api-analysis.md` for the full list of things to confirm with Buddha Air.
