# Payment gateways

Six payment methods are implemented behind one interface (`apps/api/src/integrations/payments`). Admins enable/disable
them and manage credentials in **Admin → Finance → Payment gateways**; customers are only offered methods that are
**enabled and fully configured**, for the booking's currency.

| Method | Region | Currency | Flow | Status of integration |
| --- | --- | --- | --- | --- |
| eSewa | Nepal | NPR | ePay v2 signed form POST → server-side status check | Verified in UAT (pre-existing) |
| Khalti | Nepal | NPR | KPG-2 initiate → hosted page → lookup by `pidx` | Implemented; verified against mocks |
| ConnectIPS | Nepal | NPR | RSA-signed form POST → `validatetxn` | Implemented from NCHL spec; **not yet run against NCHL UAT** |
| Stripe | International | USD | Checkout Session → session lookup + signed webhook | Implemented; verified against mocks |
| PayPal | International | USD | Orders v2 → approve → server-side capture + webhook | Implemented; verified against mocks |
| Bank Card | International | USD | Card-only Stripe Checkout, shares the Stripe account | Implemented; see "Bank Card" below |

"Verified against mocks" = covered by `apps/api/test/integration/payment-gateways.test.ts` with the provider HTTP
calls stubbed. No call has been made to a live Stripe/PayPal/Khalti/ConnectIPS account from this repository.

## How status is decided

Every gateway's **server-to-server verification is the only source of truth**. Browser redirects and webhooks only
*trigger* a verification. A forged redirect or webhook can never mark a booking paid. Outcomes:

- **Success** – verified paid, amount (and currency) match → ticket issuance starts.
- **Failure** – provider reports failed/expired → booking returns to `PAYMENT_FAILED`; customer can retry.
- **Pending** – not confirmed yet → customer sees "being processed"; polling + the reconciliation job keep checking.
- **Cancelled** – customer backed out (`?result=cancel`, Khalti "User canceled"). The attempt is verified first; only a
  still-unpaid attempt is marked `CANCELLED`. A cancelled attempt that was actually paid is recovered by reconciliation.

## Admin configuration & security

- Writes are **Super Admin only**; any admin can view status. Every change is audited (field names only, never values).
- Secrets are **write-only**: encrypted with AES-256-GCM (`SETTINGS_ENCRYPTION_KEY`, falling back to a key derived from
  `ADMIN_JWT_SECRET`) and never returned by any API, logged, or sent to the frontend. APIs report only "saved / not saved".
  **Set `SETTINGS_ENCRYPTION_KEY` in production** and keep it stable – changing it makes stored credentials unreadable.
- Sandbox and production credentials are stored separately; the *active environment* selects which set is used.
  Enabling a gateway with incomplete credentials for the active environment is refused.
- eSewa/Khalti keep working from the legacy `ESEWA_*` / `KHALTI_*` / `PAYMENT_GATEWAYS` env vars until an admin saves
  settings for them in the console (after which the console wins).
- Migration `0003_payment_gateway_settings` adds the settings table (`npm run db:migrate`; the embedded dev DB migrates on boot).

## Outstanding credentials, approvals and set-up (cannot be done from code)

**eSewa** – Production merchant code + secret key from eSewa onboarding. (UAT: published test credentials.)

**Khalti** – Live secret key (and public key) from the Khalti merchant dashboard. Test: sandbox keys from `test-admin.khalti.com`.

**ConnectIPS** (needs NCHL approval; longest lead time)
1. NCHL merchant onboarding → Merchant ID, App ID, App name, API password, and the `CREDITOR.pfx` signing file.
2. Convert the key to PEM: `openssl pkcs12 -in CREDITOR.pfx -nocerts -nodes -out creditor-key.pem`, paste it in the console.
3. Give NCHL the **Success URL** and **Failure URL** shown in the console (`/api/payments/return/connectips/{success,failure}` on the public API host). ConnectIPS uses fixed registered URLs.
4. Confirm with NCHL their `TXNID`/`REFERENCEID` length limits against our references (`EYxxxxxx-XXXXXX`, 16 chars) and the exact `validatetxn` response fields; then run a UAT transaction end-to-end. The signing/validation code follows the published spec but has not been exercised against NCHL.

**Stripe** – Stripe account (activated for live), test + live secret keys. Create a webhook endpoint (URL shown in the console; events `checkout.session.completed`, `.expired`, `.async_payment_succeeded`, `.async_payment_failed`) in each mode and paste its signing secret. Without the webhook secret payments still confirm, but only when the customer returns to eYatra. Note Stripe does not support NPR, so it is offered for USD fares only, and a Nepal-registered business may need Stripe Atlas / an eligible entity – confirm account eligibility.

**PayPal** – Business account approved for live; REST app client ID/secret (sandbox + live); optional webhook ID (URL in console; events `PAYMENT.CAPTURE.COMPLETED/DENIED`, `CHECKOUT.ORDER.APPROVED`). PayPal availability for Nepal-based merchants is limited – confirm with PayPal before relying on it in production. USD only.

**Bank Card** – Runs on the **Stripe** account (card-only Checkout), so it needs Stripe's keys and has the same eligibility caveat. It is *not* a Nepali bank-acquirer integration: NIC Asia / Nabil / Global IME etc. card gateways need their own `IPaymentGateway` module once the bank supplies its API specification (add it next to `stripe.gateway.ts` and register it in `registry.ts`). The accepted-networks list is shown to customers; blocking individual networks must be configured in Stripe (Radar rules).

## Known gaps / follow-ups

- Provider logos are drawn wordmark tiles (`apps/web/src/components/PaymentLogos.tsx`), not official brand assets. Drop the official files into `apps/web/src/assets/payments/` and register them in the `OFFICIAL` map.
- No "test connection" button in the console yet (credentials are validated for presence/format only; real validation happens on the first payment).
- Refunds are still processed manually via the existing admin refund queue; no gateway refund API is called.
- Stripe/PayPal/Bank Card are USD-only. Buddha Air's USD **ticket issuance** still fails vendor-side (see the sandbox notes), so a successful USD payment is recorded and flagged for ticketing follow-up – verify before enabling USD methods in production.
- The Buddha Air logo is wired for the customer web app; the admin app's airline page still uses the monogram.
