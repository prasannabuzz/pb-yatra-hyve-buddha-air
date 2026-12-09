# Buddha Air Reservation API (V2) — Analysis

Sources inspected (the only sources of truth for this integration):

| File | Content |
|---|---|
| `Flight Booking API Documentation.pdf` (5 pages) | Narrative description, request field tables, Net Fare formula |
| `ReservationApisV2.json` | Postman v2.1 collection with 7 requests and example bodies — **no saved responses** |

Nothing below is assumed beyond these two files. Where the documents are silent or contradict each other, it is listed under [Gaps](#gaps-and-ambiguities) and the code makes that behaviour **configurable** rather than guessing.

## 1. Environments

* "Base URLs for Sandbox (Testing) and Production environments will be provided separately by your account manager."
* The Postman collection uses a `{{baseUrl}}` variable — no URL is published.
* → eYatra reads `BUDDHA_AIR_BASE_URL` and `BUDDHA_AIR_ENV` (`sandbox` | `production` | `stub`) from the environment. Without a base URL the provider reports `NOT_CONFIGURED` and search returns a clear error — **no fallback data is ever shown**.

## 2. Authentication

| Aspect | What the docs say |
|---|---|
| Mechanism | `username`, `password`, `agency_id` "provided during onboarding" |
| Where | In the JSON body of **Flight Search** only ("Ensure valid credentials are passed in every Search request") |
| Other endpoints | Postman marks Reserve / Issue / Lookup / Status / Sectors / Invoice as `noauth`, no credential fields in body |
| Headers | Postman FlightSearch carries `X-SIGNATURE` (64 hex chars ⇒ looks like SHA-256) and `X-TIMESTAMP` (unix seconds). **The PDF does not mention them and no signing algorithm is documented.** |

Implementation: credentials are server-side env vars only (`BUDDHA_AIR_USERNAME`, `BUDDHA_AIR_PASSWORD`, `BUDDHA_AIR_AGENCY_ID`) and are masked in every log. Signing is a pluggable strategy (`BUDDHA_AIR_SIGNING_MODE=none|hmac_sha256`, `BUDDHA_AIR_SIGNING_SECRET`), default `none`, pending confirmation from Buddha Air of the exact string-to-sign.

The Postman example body contains sample values (`B2CBUD` / `123456` / `111111`). These are treated as documentation placeholders and are **not** embedded anywhere in the code.

## 3. Endpoints

All paths are relative to `{{baseUrl}}`. All bodies are JSON.

| # | Name | Method & path | Purpose | Depends on |
|---|---|---|---|---|
| 1 | Sectors | `GET /api/v1/json/external/sectors` | Active airports ("sector codes and names") | — |
| 2 | Flight Search | `POST /api/v1/json/external/flight-search` | Live availability & gross fares; returns `flight_search_id` per option | 1 (codes) |
| 3 | Flight Reserve | `POST /api/v1/json/external/flight-reserve` | Hold seat(s) and lock fare. "Must be called before ticket issuance." | 2 (`flight_search_id`) |
| 4 | Issue Ticket | `POST /api/v1/json/external/issue_ticket` | Submit passenger manifest, generate e-ticket. "Usually triggers the actual billing/deduction from the agency balance." | 3 |
| 5 | Transaction Lookup | `GET /api/v1/json/external/lookup/transaction/{transaction_id}` | Look up a ticketing transaction by the `transaction_id` we sent in #4 | 4 |
| 6 | Flight Status | `GET /api/v1/json/external/flight-status/sector-pair/{from}/{to}` | Operational status for a sector pair | — |
| 7 | Download Invoice | `GET /api/v1/json/external/download-invoice/pnr/{pnr}` | Invoice for a PNR | 4 (PNR) |

### 3.1 Flight Search request

| Field | Type | Required | Notes |
|---|---|---|---|
| `username`, `password`, `agency_id` | string | yes | credentials |
| `sector_from`, `sector_to` | string | yes | airport codes from Sectors |
| `departure_date` | string | yes | `YYYY-MM-DD` strictly |
| `return_date` | string | for `R` | "Not required for One way" |
| `trip_type` | string | yes | `O` one-way, `R` round-trip |
| `nationality` | string | yes | ISO country code (e.g. `NP`) — fares differ by nationality |
| `no_of_adult`, `no_of_child` | int | yes | **no infant field** |
| `customer_id` | string | optional | Postman only, "optional" |

### 3.2 Flight Reserve request

```json
{ "flight_search_id": ["<uuid>"], "mobile_no": null, "email": null, "contact_name": null, "remarks": null }
```
Round trip: "ensure … both flight IDs are included in the reservation array".
(The PDF annotates `flight_search_id` as "Optional", which contradicts its own purpose; eYatra always sends it.)

### 3.3 Issue Ticket request

| Field | Notes |
|---|---|
| `flight_search_id` | array — same as reservation |
| `passengers[]` | count must equal `no_of_adult + no_of_child` |
| `passengers[].pax_type` | `ADULT` \| `CHILD` |
| `passengers[].title` | Postman example `Mr` (not in PDF table) |
| `passengers[].gender` | **PDF: `M` or `F`; Postman: `Male`** — conflict, configurable |
| `passengers[].first_name`, `last_name`, `nationality` | |
| `passengers[].remarks`, `royal_club_card_number` | optional |
| `transaction_id` | optional — our idempotency/reconciliation key (used by Lookup) |
| `invoice_party` | string |
| `pan_no` | optional, corporate tax |
| `contact_name`, `contact_phone` | required |
| `contact_email`, `gateway_id` | optional |

No date of birth, passport or ID document fields exist in the API.

## 4. Responses

**Neither document defines a single response body, status code, or error format.** Consequences:

* `apps/api/src/integrations/airlines/buddha-air/buddha-air.mapper.ts` is the *only* place that interprets Buddha Air JSON. It searches for plausible keys, validates the result with Zod, and **drops (and logs) any item it cannot map with certainty** rather than inventing values.
* Every raw request/response is stored (masked) in `api_transactions` so the mapping can be finalised quickly against the sandbox.
* A ticket is recorded as issued only when the issue response contains an explicit success indicator **and** a PNR (see §6). A PNR alone never means "ticketed".

## 5. Lifecycle (as documented)

```
Sectors → Flight Search → (customer selects) → Flight Reserve (hold)
       → [collect passenger details, take payment — eYatra side]
       → Issue Ticket (billing from agency balance) → Transaction Lookup / Download Invoice
```
Flight Status is independent.

## 6. Net Fare (PDF §8)

Search fares are **gross**. eYatra must compute what it owes Buddha Air:

```
VAT  = 13% × (FareCharge + Surcharge − Commission)   unless GST sector
GST  =  5% × (FareCharge + Surcharge − Commission)   only GST sectors (e.g. VNS–KTM, CCU–KTM); 0 on AVT fares
Net  = FareCharge + Surcharge − Commission + VAT + GST + PSC
```
VAT and GST are mutually exclusive. Implemented in `apps/api/src/modules/fares/fare-calculator.ts` using integer paisa arithmetic and verified against the PDF's worked examples (7280 and 7054) in unit tests. Commission (`FARE_COMMISSION_*`) and an optional eYatra service fee (`PLATFORM_SERVICE_FEE_NPR`) are configurable; GST sectors are configurable (`BUDDHA_AIR_GST_SECTORS`).

## 7. Capability matrix

| Capability | Status | eYatra behaviour |
|---|---|---|
| Airport list | ✅ Sectors | Synced into `airports` (reference data, not inventory) |
| One-way / round-trip search | ✅ | Both supported |
| Adults / children | ✅ | |
| **Infants** | ❌ not in API | Shown in UI as unavailable online, with explanation |
| Fare revalidation / quote | ❌ no endpoint | eYatra re-runs Flight Search and matches the selected flight before reserving; fare changes require customer acceptance |
| Hold / reservation | ✅ Reserve | |
| Hold expiry time | ❌ undocumented | Read from response if present, else `BUDDHA_AIR_HOLD_MINUTES` |
| PNR | ⚠️ implied by invoice endpoint | Captured from reserve or issue response if present |
| Payment collection | ❌ not airline's job | eYatra payment gateways (eSewa, Khalti, …); airline bills agency balance at issuance |
| Ticket issuance | ✅ Issue Ticket | Only after backend-verified payment |
| Idempotency | ⚠️ via optional `transaction_id` + Lookup | eYatra always sends a unique `transaction_id` per booking and reconciles with Lookup on timeout/ambiguity |
| E-ticket document | ⚠️ Invoice only | eYatra generates its own e-ticket PDF from airline-confirmed data and proxies the airline invoice |
| Booking retrieval by PNR | ❌ | eYatra uses its own records + Transaction Lookup |
| **Cancellation** | ❌ not in API | Customers can *request* cancellation; operations handles it with the airline offline; recorded in `cancellations` |
| **Refund** | ❌ not in API | Recorded and tracked in `refunds`; payment-side refund executed by finance |
| Flight status | ✅ | Shown on booking page and home page |
| International sectors | Mentioned in overview | Architecture supports it; GST logic configurable |

## Verified against the UAT sandbox (2026-12-09)

Base URL `https://uat.resv.buddhatech.info`. The sections above describe what the vendor documents say; this section is what the sandbox actually does. `apps/api/test/fixtures/buddha-air-sandbox.ts` holds trimmed real payloads and `npm run test:integration:sandbox -w @eyatra/api` re-checks everything live (`SANDBOX_RESERVE=1` also holds a seat, `SANDBOX_ISSUE=1` also issues a ticket, then looks it up and downloads the invoice).

| Topic | Observed |
|---|---|
| Envelope | Every JSON response is `{ payload, message, success, code }`. Errors are HTTP 400 with `payload: null` (422 for schema errors; the 422 body echoes the request, including the password — we mask it in logs). |
| Auth | Username / password / `agency_id` in the Flight Search body only. All three are required (`agency_id` missing → 422). Any `agency_id` value is accepted by search and reserve, so the stub value works for those. No `X-SIGNATURE` was needed (`BUDDHA_AIR_SIGNING_MODE=none`). Wrong credentials → 400 `Invalid username or password`. |
| Sectors | `payload: [{ name: 'KATHMANDU', code: 'KTM' }]` — names are upper case (we title-case them). `CHT` (Charter) is listed but every search on it fails, so it is hidden. `MTN` (Mountain flight), `VNS`, `CCU`, `LKO` are searchable; CCU / LKO had no flights on the dates tried. |
| Search | `payload.outbound_flights[]` / `inbound_flights[]`. Items: `flight_search_id`, `flight_no` (bare, e.g. `601`), `sector_pair`, `flight_time` (departure), `arrival_time`, `class_code`, `baggage` (kg), `refund`, `cancellation_before_24`, `cancellation_after_24`, and `air_fare[0]` with `fare_charge`, `surcharge`, `psc`, `vat`, `gst`, `commission_amt`, `net_fare` and `child_*` variants (no `child_psc` — PSC is shared) plus `currency`. No seat counts, no aircraft, no hold time. Max 8 travellers per search. A day with no flights is a 400 `No flights found`. |
| Currency | **Nationality decides the currency.** `NP` and `IN` → NPR. Every other nationality tried (US, GB, CN, BD, LK, JP, BT, PK) → USD, with a separate USD tariff (not a conversion). |
| Net Fare | Our calculator reproduces `net_fare` exactly (NPR and USD, adult and child, KTM-PKR / BIR / VNS / MTN) when given the airline's own `commission_amt`. VAT is 13 % on every sector tried, including KTM-VNS (the airline reports `gst: 0`), so the regime is read from the response (`gst > 0` → GST, else VAT) and `BUDDHA_AIR_GST_SECTORS` is only the fallback. |
| Reserve | `payload: { pnr, no_of_pax, ttl, flights[], booking_status }`. `ttl` is a zone-less timestamp in **Nepal time**, 15 minutes after the call. Bogus id → 400 `No seat available for this flight`. |
| Issue ticket | `payload` is one row per passenger: `pnr`, `name` (full name, one string), `ticket_no`, `flight_no`, `sector_pair`, fare fields. Gender `Male`/`Female` is accepted; `M`/`F` was not tried on a fresh hold (`Flight is already booked` on the retry). Re-issuing the same hold → 400 `Flight is already booked`. |
| Lookup | `GET lookup/transaction/{id}` returns the same rows. Unknown id → 200 with `payload: []`. |
| Flight status | `payload: [{ flight_no, departure, arrival, flight_time, revised_time, flight_status, flight_remarks }]`. |
| Invoice | `GET download-invoice/pnr/{pnr}` returns a PDF directly (`application/pdf`). Unknown PNR → 400 `Invalid PNR`. |

### Known sandbox defect — USD ticket issuance fails

`issue_ticket` on a fare that was searched with a foreign nationality (USD) fails inside Buddha Air's own code: `400 '>=' not supported between instances of 'datetime.date' and 'NoneType'`. It reproduces for every passenger nationality, with one adult, with or without `gateway_id`, and with a different `agency_id`; the same call for an NPR fare succeeds. Search and reserve work for USD. eYatra handles it correctly (the booking moves to `TICKETING_FAILED`, the customer is told the payment is safe, operations can refund from the admin console), but **USD tickets cannot be issued end to end until Buddha Air fixes this** — raise it with them before enabling foreign-national sales.

## Gaps and ambiguities

Items to confirm with Buddha Air before go-live (also listed in `docs/deployment.md`):

1. Sandbox and production base URLs.
2. Credentials (username, password, agency_id) for sandbox.
3. `X-SIGNATURE` / `X-TIMESTAMP`: required? algorithm, secret, string-to-sign, which endpoints.
4. Whether Reserve / Issue / Lookup / Invoice need credentials or session tokens (collection says `noauth`).
5. Response schemas and error format for all 7 endpoints (field names for fare charge, surcharge, PSC, fare type/AVT, seats, times, PNR, ticket numbers, hold expiry).
6. Gender format: `M`/`F` (PDF) vs `Male` (Postman). Configurable: `BUDDHA_AIR_GENDER_FORMAT=word|letter`.
7. Allowed `title` values and how children are titled.
8. Hold duration and what happens on expiry.
9. Meaning of `invoice_party` and `gateway_id`.
10. Infant handling.
11. Cancellation / void / refund process for API-issued tickets.
12. Agency balance top-up and low-balance error codes.
13. Rate limits.
14. Whether `transaction_id` must be globally unique and its max length.
