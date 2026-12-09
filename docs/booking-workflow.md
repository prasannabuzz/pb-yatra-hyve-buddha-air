# eYatra — Booking Workflow

## Customer journey ↔ API calls

| # | Customer step | eYatra backend | Buddha Air call | Booking status |
|---|---|---|---|---|
| 1 | Opens home page | `GET /api/airports` (cached sectors) | Sectors (sync, cached `AIRPORT_CACHE_MINUTES`) | — |
| 2 | Searches | `POST /api/flights/search` → offers stored in `search_offers` with TTL | Flight Search | — (search results, not a booking) |
| 3 | Selects flight(s) | Offer snapshot kept client-side by `offerId` | — | — (selected flight) |
| 4 | Enters passengers + contact, clicks *Continue to payment* | `POST /api/bookings` (Idempotency-Key) → validates passengers vs search pax counts, creates booking | — | `PASSENGER_DETAILS_SUBMITTED` |
| 5 | (automatic) | **Revalidation**: re-run search, match flight number + date + departure time + class. Fare changed ⇒ `FARE_CHANGED` returned, customer must accept new price | Flight Search | `RESERVATION_PENDING` |
| 6 | (automatic) | Reserve with fresh `flight_search_id`(s) | Flight Reserve | `RESERVED` (hold expiry stored) or `FAILED` |
| 7 | Chooses eSewa / Khalti, pays | `POST /api/bookings/:ref/payments` — one pending payment per booking; amount from server-side pricing | — | `PAYMENT_PENDING` |
| 8 | Returns from gateway | `GET /api/payments/callback/:gateway` — **server-to-server verification** with gateway; amount & reference checked | — | `PAYMENT_SUCCESS` / `PAYMENT_FAILED` |
| 9 | (automatic) | CAS `PAYMENT_SUCCESS → TICKET_ISSUANCE_PENDING`, then issue with `transaction_id = booking.provider_transaction_id` | Issue Ticket | `TICKETED` only on explicit airline success; otherwise stays `TICKET_ISSUANCE_PENDING` (reconciled) or `TICKETING_FAILED` |
| 10 | Sees confirmation, downloads e-ticket | `GET /api/bookings/:ref/eticket.pdf` (only when `TICKETED`), `GET …/invoice` | Download Invoice | — |
| 11 | Manage booking | lookup by reference or PNR + email, or account | Flight Status, Transaction Lookup | — |

Distinct concepts shown in the UI:

* **Search result** — transient offer, may vanish.
* **Selected flight** — customer's choice, not held.
* **Reserved** — seat held by airline until `hold_expires_at`; *not paid, not ticketed*.
* **Paid** — eYatra holds verified funds; *not yet a ticket*.
* **Ticketed** — airline confirmed issuance; ticket numbers/PNR displayed; e-ticket downloadable.

## State machine

```
PASSENGER_DETAILS_SUBMITTED ──► RESERVATION_PENDING ──► RESERVED ──► PAYMENT_PENDING ──► PAYMENT_SUCCESS ──► TICKET_ISSUANCE_PENDING ──► TICKETED
        │                              │                  │  ▲             │                                        │   │
        │                              ▼                  │  └── PAYMENT_FAILED (retry while hold valid)          │   └─► TICKETING_FAILED ──► REFUND_PENDING ──► REFUNDED
        │                         FAILED / FARE_CHANGED   ▼                                                        │
        └──────────────► CANCELLED ◄────────────── EXPIRED (hold lapsed, unpaid)                                  ▼
                                                                                    TICKETED ──► CANCELLATION_REQUESTED ──► CANCELLED ──► REFUND_PENDING ──► REFUNDED
```

Authoritative table: `packages/shared/src/booking-status.ts` (`BOOKING_TRANSITIONS`). Any transition not in the table throws `INVALID_STATE_TRANSITION`.

Notes:
* `FARE_CHANGED` is not a status — revalidation returns the new price and the booking stays `PASSENGER_DETAILS_SUBMITTED` until the customer accepts (`POST /api/bookings/:ref/accept-fare`).
* `PAYMENT_FAILED → PAYMENT_PENDING` is allowed only while the hold is valid.
* A payment confirmed after the hold expired still proceeds to issuance (the airline is the authority); if issuance fails the booking becomes `TICKETING_FAILED` and is queued for refund.

## Guarantees

| Risk | Prevention |
|---|---|
| Duplicate booking (double click, retry) | `Idempotency-Key` header → unique `bookings.idempotency_key`; same key returns the same booking |
| Duplicate payment | Partial unique index: one `PENDING` and one `SUCCESS` payment per booking; initiation returns the existing pending payment |
| Callback replay | Payment verification is idempotent: an already-`SUCCESS` payment is not re-processed |
| Double ticket issuance | CAS transition `PAYMENT_SUCCESS → TICKET_ISSUANCE_PENDING` succeeds for exactly one caller; ticket rows unique per passenger × segment |
| Ticket without payment | Issuance service requires a `SUCCESS` payment whose verified amount ≥ booking total |
| Lost issue response (timeout) | Booking stays `TICKET_ISSUANCE_PENDING`; reconciliation worker calls Transaction Lookup with our `transaction_id` — never blindly re-issues |
| Forged "payment success" from browser | Status only changes after server-to-server verification with the gateway |
| Stale hold | Worker expires unpaid `RESERVED`/`PAYMENT_PENDING` bookings after `hold_expires_at` |

## Reconciliation worker (every `JOBS_INTERVAL_SECONDS`)

1. Expire unpaid holds past `hold_expires_at`.
2. Re-verify `PENDING` payments older than 2 min with their gateway.
3. Bookings in `PAYMENT_SUCCESS` (e.g. crash between steps) → trigger issuance.
4. Bookings in `TICKET_ISSUANCE_PENDING` older than 1 min → Transaction Lookup; resolve to `TICKETED` or, after `TICKETING_MAX_LOOKUPS`, `TICKETING_FAILED` (requires operations follow-up).
5. Purge expired `search_offers`.

Admins can trigger the same steps for a single booking from the dashboard.

## Cancellation & refund

The Buddha Air API exposes no cancellation or refund endpoint. eYatra therefore:
* lets customers submit a **cancellation request** (`CANCELLATION_REQUESTED`), clearly labelled "subject to airline confirmation";
* operations staff process it with Buddha Air offline and record the outcome in the admin app (`CANCELLED`, refund amount);
* finance records the refund in the payment gateway and marks the refund `PROCESSED` (`REFUNDED`).
Unpaid reserved bookings can be cancelled by the customer immediately (no airline call exists to release the hold; it lapses on its own).
