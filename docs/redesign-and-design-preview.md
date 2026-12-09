# eYatra redesign & design preview

## Where to look

| URL (web dev server, :5173) | What it is |
|---|---|
| `/design-preview` | Review landing page: pick the customer app or the admin console |
| `/preview/customer/*` | The real customer app, running on **demo data** |
| `/preview/admin/*` | The real admin console, running on **demo data** |
| `/` … | The live customer site (real eYatra API) |
| `:5174/` | The live admin console (real eYatra admin API) |

A dark bar at the top of every preview page switches between the two products, returns to the review page, and resets the demo data.

## How the preview is isolated

- Both apps call the API through a single function (`apps/web/src/lib/api.ts` → `request`, `apps/admin/src/api.ts` → `api`). When the page path starts with `/preview/`, that function answers from an in-browser mock instead of `fetch`:
  - `apps/web/src/demo/customer-mock.ts`
  - `apps/admin/src/demo/admin-mock.ts`
- The mocks return the same response shapes as `apps/api`, so the preview runs the same page code as production. They're lazy-loaded chunks, so live pages never download them.
- Nothing in preview mode reaches the eYatra API, Buddha Air or a payment gateway: no seats are held, nothing is charged, and no tickets are issued or cancelled. Payment goes to a simulated gateway page (`/preview/customer/pay/:ref`). Admin actions change only an in-memory copy and show a "Demo" toast.
- Everything invented is labelled: a "Demo data" tag in both shells, a banner on the customer site, and "specimen" marks on e-tickets.
- `vite dev` always enables the preview. Production builds include it only with `VITE_DESIGN_PREVIEW=true` (for example on a staging review site). Without that flag, `/preview/*` is just a normal route on the live site.

Demo shortcuts: booking `EYDEMO01` or PNR `K7Q2XP` with `demo@eyatra.test`, any login, OTP code `246810`.

## Design system

Tokens live in `packages/ui/src/theme.css` (Tailwind v4 `@theme`). Shared marks and the status vocabulary (`StatusPill`, `statusTone`, `Logo`, `AirlineMonogram`, `DemoTag`) live in `packages/ui/src/index.tsx`. Each app keeps its own components: the customer app has spacious forms, marigold CTAs and bottom sheets; the admin console has dense `DataTable`s, a `Drawer`, `StatCard`s and SVG charts (`apps/admin/src/components/charts.tsx`, palette checked for colour-vision separation).

## Screens

**Customer:** home (search widget, popular routes and destinations, inspiration, why eYatra, support), results (date strip, time/price/refundable filters, sorting, round-trip leg selection), a 5-step journey (Flight → Passengers → Review → Payment → Ticket), and a booking page that shows **reservation**, **payment** and **ticket issuance** as three separate confirmations. Also manage booking (by reference or PNR), flight status, help centre, login/register, forgot password with an emailed code, profile and trips, and a printable e-ticket.

**Admin:** dashboard (8 KPIs, booking trend, status mix, revenue, recent bookings, upcoming departures, recent transactions), bookings (search, filters, sortable columns, pagination, CSV export, detail with operations actions), reservations queue (hold countdown), ticket queue (retry issuance, print ticket), payments, refunds, customers and profiles, Buddha Air integration health and API log, reports (bookings, revenue, routes, payments, cancellations, airline performance; 7/30/90 days), system, and staff.

## API endpoints added for the redesign

Every screen in the preview is now backed by the live API (`apps/api/src/modules/admin/admin-queries.ts`, `apps/api/src/modules/auth/password-reset.ts`). Tests: `apps/api/test/integration/admin-console-endpoints.test.ts`.

| Endpoint | What it does |
|---|---|
| `GET /api/admin/customers?q=&segment=registered\|guest\|frequent` | Everyone who has booked (grouped by contact email, case-insensitive) plus registered accounts with no bookings. Returns totals, spend, top route, and `stats`. |
| `GET /api/admin/customers/:id` | Profile, bookings and activity. The id is the URL-safe base64 of the contact email, because guests have no account id. |
| `GET /api/admin/reports?days=7..90` | Totals vs the previous period, daily series, routes, payment providers, cancellations and refunds, airline performance. Super admin, operations and finance only (support gets 403, and the menu item is hidden). Rates that can't be worked out yet come back as `null` and show as "—". |
| `GET /api/admin/bookings` | Rows now include `paymentStatus`, `ticketStatus`, `holdExpiresAt`, `ticketNumbers`, `contactEmail`, `customerId`, `gateway`, `airline`. New filters: `paymentStatus`, `ticketStatus`, `departFrom`, `sort=departure`, comma-separated `status`. Search also matches ticket numbers. |
| `GET /api/admin/payments` | New `gateway` and `q` filters. Rows include `customer` and the linked `refund`. |
| `GET /api/admin/dashboard` | Adds `bookingsDaily` (30 days, Nepal time) and `totals.cancelled`. |
| `POST /api/bookings/lookup` | `reference` accepts an eYatra reference or the airline PNR (always together with the booking email). |
| `POST /api/auth/password/forgot` → `/verify` → `/reset` | Emails a 6-digit code. It never says whether the email has an account, stores only a bcrypt hash, expires after 15 minutes, locks after 5 wrong tries, is single use, and replaces older codes. New table `password_resets` (migration `0001_password_resets.sql`). |

Notes:
- Password reset needs SMTP in production. Without SMTP, local development prints the code in the API log (never in production).
- Reports are computed per request from the selected window. That's fine at current volumes. If bookings grow into the tens of thousands per quarter, move the aggregation into SQL or a nightly rollup.
- Run `npm run db:migrate -w @eyatra/api` on Postgres before deploying. The embedded dev database migrates itself on start.

Support phone numbers and email in `apps/web/src/lib/brand.ts` are **placeholders**.
