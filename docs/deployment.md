# eYatra — Deployment & Operations

## 1. What must be obtained before go-live

| Item | From | Used for | Env var(s) |
|---|---|---|---|
| Sandbox + production base URLs | Buddha Air account manager | All airline calls | `BUDDHA_AIR_BASE_URL`, `BUDDHA_AIR_ENV` |
| API username / password / agency id | Buddha Air onboarding | Flight Search credentials | `BUDDHA_AIR_USERNAME`, `BUDDHA_AIR_PASSWORD`, `BUDDHA_AIR_AGENCY_ID` |
| `X-SIGNATURE` algorithm & secret (if required) | Buddha Air | Request signing | `BUDDHA_AIR_SIGNING_MODE`, `BUDDHA_AIR_SIGNING_SECRET`, `BUDDHA_AIR_SIGNING_PAYLOAD` |
| Sample responses for all 7 endpoints | Buddha Air sandbox | Confirm `buddha-air.mapper.ts` aliases | — |
| Agency balance top-up | Buddha Air | Ticket issuance bills this balance | — |
| Commission cap | Buddha Air contract | Discount passed to customers | `FARE_COMMISSION_*_NPR` |
| eSewa merchant product code + secret | eSewa | Payments | `ESEWA_PRODUCT_CODE`, `ESEWA_SECRET_KEY`, `ESEWA_ENV` |
| Khalti live secret key | Khalti merchant dashboard | Payments | `KHALTI_SECRET_KEY`, `KHALTI_ENV` |
| Fonepay / bank gateway specs | Provider | Not implemented yet — add an `IPaymentGateway` | — |
| SMTP credentials + verified sender domain | Email provider | E-ticket emails | `SMTP_*` |
| PAN number for invoicing (optional) | eYatra finance | `pan_no` on issue_ticket | `BUDDHA_AIR_PAN_NO` |

The open questions about the API itself are listed in `docs/buddha-air-api-analysis.md` → *Gaps and ambiguities*.

## 2. Sandbox certification checklist

1. Fill `apps/api/.env` with sandbox values (`BUDDHA_AIR_ENV=sandbox`).
2. Run the live read-only suite and inspect the printed, masked payloads:
   ```bash
   npm run test:integration:sandbox -w @eyatra/api
   ```
   If any search items are reported as *dropped*, add the real field names to the alias lists at the top of `apps/api/src/integrations/airlines/buddha-air/buddha-air.mapper.ts` and add a unit test with the real (anonymised) response.
3. Opt-in hold test: `SANDBOX_RESERVE=1 npm run test:integration:sandbox -w @eyatra/api`.
4. Do one full booking through the UI with eSewa UAT, then confirm in the admin app:
   * booking `TICKETED`, ticket numbers present;
   * `api_transactions` show `issue-ticket` SUCCESS and payloads are masked;
   * invoice download works.
5. Force failures (wrong credentials, past hold expiry) and confirm the UI and admin show them correctly.

## 3. Environments

| | Development | Staging | Production |
|---|---|---|---|
| Database | Embedded PGlite (`.data/`) | PostgreSQL | PostgreSQL (managed, PITR backups) |
| Buddha Air | `stub` or `sandbox` | `sandbox` | `production` |
| Payments | `DEV_PAYMENT_GATEWAY_ENABLED=true` and/or eSewa UAT | eSewa UAT / Khalti sandbox | live |
| `COOKIE_SECURE` | false | true | true |

`NODE_ENV=production` refuses to start if: JWT secrets are defaults, the dev gateway is enabled, `BUDDHA_AIR_ENV=stub`, `DATABASE_URL` is not Postgres, `COOKIE_SECURE` is false, or rate limiting is disabled.

## 4. Deploying with Docker Compose

```bash
cp apps/api/.env.example apps/api/.env   # fill in production values, NODE_ENV=production
```

```bash
export POSTGRES_PASSWORD="$(openssl rand -base64 24)"
```

```bash
docker compose up -d --build
```

* `migrate` runs Drizzle migrations once, then `api` starts.
* `web` (nginx) serves the customer site on `:8080` and the admin site on `:8081`, both reverse-proxying `/api` to the API. The customer host returns 404 for `/api/admin/*`.
* Put TLS in front (load balancer, Caddy or certbot). Set `PUBLIC_WEB_URL`, `PUBLIC_ADMIN_URL` and `PUBLIC_API_URL` to the public HTTPS origins (`PUBLIC_API_URL` = customer origin, because `/api` is proxied there; eSewa/Khalti call back to it).
* Restrict the admin host (`:8081`) by VPN or IP allow-list at the edge.
* Create the first admin: set `ADMIN_BOOTSTRAP_EMAIL` / `ADMIN_BOOTSTRAP_PASSWORD` and run
  ```bash
  docker compose run --rm api node dist/db/seed-cli.js
  ```
  then remove the bootstrap password from the env file.

These Docker files were written but **not built in this environment** (no Docker daemon was running); build them once in CI before relying on them.

## 5. Database migrations

* Schema source: `apps/api/src/db/schema.ts`. Generate after changes: `npm run db:generate -w @eyatra/api` (commit the SQL in `apps/api/drizzle/`).
* Apply: `npm run db:migrate -w @eyatra/api` (or the `migrate` compose service). Migrations are forward-only; take a backup before applying in production.

## 6. Scaling notes

* The API is stateless (JWT cookies, DB-backed offer cache), so it can run several replicas behind a load balancer.
* The reconciliation worker runs in every replica; its transitions are compare-and-set, so concurrent runs are safe. To reduce duplicate gateway/airline lookups, set `JOBS_ENABLED=false` on all but one replica.
* Rate limits are per-process (in-memory). With several replicas, put a shared limiter at the edge or swap `express-rate-limit`'s store for Redis.

## 7. Monitoring

| Signal | Where |
|---|---|
| Structured JSON logs (pino) | stdout → your log stack. Credentials and PII are redacted. |
| Health | `GET /api/health` (used by Docker `HEALTHCHECK`) |
| Airline/gateway call success, latency, failures | Admin → Integrations (from `api_transactions`) |
| Stuck bookings | Admin dashboard tiles: *Paid, awaiting ticket*, *Failed*, *Needs attention* |
| Alert suggestions | `TICKETING_FAILED` count > 0; `api_transactions` with `AUTH_FAILED`; Buddha Air search failure rate > 20% for 5 min; payments `PENDING` > 15 min |

Retention: purge `api_transactions` older than your policy (e.g. 180 days); search offers are purged automatically after 1 hour.

## 8. Operational runbook

| Situation | Action |
|---|---|
| Booking `TICKET_ISSUANCE_PENDING` for minutes | Worker checks Transaction Lookup each minute. Admin → booking → *Reconcile*. After `TICKETING_MAX_LOOKUPS` it becomes `TICKETING_FAILED`. |
| `TICKETING_FAILED` | Check API call payloads in admin. If the airline confirms offline that it issued, use *Retry ticketing* (it runs a lookup first and does not re-issue if issued). Otherwise *Start refund*. |
| Cancellation request | Process with Buddha Air (no API), then Approve/Reject in admin with a note and refund amount. |
| Refund pending | Finance refunds in the gateway merchant portal and records the gateway reference in Admin → Refunds. |
| Duplicate payment | Shown as payment `REFUNDED` + refund `PENDING`; process like any refund. |
