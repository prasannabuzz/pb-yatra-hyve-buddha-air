import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from '../../core/errors';
import { httpRequest } from '../../core/http-client';
import { ConfiguredGateway, headerOf } from './base.gateway';
import type { CallbackData, PaymentInitiation, PaymentInitiationInput, VerificationInput, VerificationResult, WebhookEvent } from './types';

/**
 * Stripe Checkout (hosted). Redirect the customer to the Checkout Session URL, then confirm with a
 * server-side session lookup (`payment_status === 'paid'`). A signed webhook additionally triggers that
 * same lookup so payments confirm even when the customer never returns. Amounts are USD cents.
 */
const API = 'https://api.stripe.com/v1';
const WEBHOOK_TOLERANCE_S = 300;
const HANDLED_EVENTS = new Set(['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'checkout.session.expired']);

export function verifyStripeSignature(rawBody: string, header: string | undefined, secret: string, now = Date.now()): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]));
  const t = Number(parts.t);
  if (!t || Math.abs(now / 1000 - t) > WEBHOOK_TOLERANCE_S) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  return header.split(',').some((p) => {
    if (!p.startsWith('v1=')) return false;
    const a = Buffer.from(p.slice(3));
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}

export class StripeGateway extends ConfiguredGateway {
  readonly code: string = 'stripe';
  readonly displayName: string = 'Stripe';
  readonly currencies: readonly string[] = ['USD'];

  /** Bank Card narrows Checkout to cards. */
  protected cardOnly = false;

  protected auth(): Record<string, string> {
    return { Authorization: `Bearer ${this.creds().values.secretKey}` };
  }

  async initiate(i: PaymentInitiationInput): Promise<PaymentInitiation> {
    const form: Record<string, string> = {
      mode: 'payment',
      success_url: i.successUrl,
      cancel_url: i.cancelUrl,
      client_reference_id: i.merchantReference,
      customer_email: i.contact.email,
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': i.currency.toLowerCase(),
      'line_items[0][price_data][unit_amount]': String(Math.round(i.amount * 100)),
      'line_items[0][price_data][product_data][name]': `eYatra flight booking ${i.bookingReference}`,
      'metadata[merchant_reference]': i.merchantReference,
      'metadata[booking_reference]': i.bookingReference,
      'payment_intent_data[metadata][merchant_reference]': i.merchantReference,
    };
    if (this.cardOnly) form['payment_method_types[0]'] = 'card';
    const res = await httpRequest<Record<string, unknown>>({
      provider: this.code,
      operation: 'payment-initiate',
      method: 'POST',
      url: `${API}/checkout/sessions`,
      headers: { ...this.auth(), 'Idempotency-Key': i.merchantReference },
      form,
      timeoutMs: 20000,
      bookingId: i.bookingId,
    });
    const j = res.json ?? {};
    if (res.status >= 400 || typeof j.url !== 'string' || typeof j.id !== 'string') {
      const msg = (j.error as { message?: string } | undefined)?.message;
      throw new AppError('PROVIDER_REJECTED', `${this.displayName} could not start the payment${msg ? `: ${msg}` : ` (${res.status})`}`);
    }
    return { kind: 'redirect', url: j.url, gatewayReference: j.id };
  }

  parseCallback(query: Record<string, unknown>): CallbackData {
    return { gatewayReference: null, claimedStatus: typeof query.result === 'string' ? query.result : null, signatureValid: null, raw: query };
  }

  async verify(v: VerificationInput): Promise<VerificationResult> {
    if (!v.gatewayReference) return { status: 'PENDING', gatewayReference: null, amount: null, message: 'No session yet', raw: null };
    const res = await httpRequest<Record<string, unknown>>({
      provider: this.code,
      operation: 'payment-lookup',
      method: 'GET',
      url: `${API}/checkout/sessions/${encodeURIComponent(v.gatewayReference)}`,
      headers: this.auth(),
      timeoutMs: 15000,
      bookingId: v.bookingId,
      retries: 1,
    });
    const j = res.json ?? {};
    const amount = typeof j.amount_total === 'number' ? j.amount_total / 100 : null;
    const currency = String(j.currency ?? '').toUpperCase();
    if (j.payment_status === 'paid' || j.payment_status === 'no_payment_required') {
      if (v.currency && currency && currency !== v.currency.toUpperCase()) return { status: 'FAILED', gatewayReference: v.gatewayReference, amount, message: `Currency mismatch (${currency})`, raw: j };
      return { status: 'SUCCESS', gatewayReference: v.gatewayReference, amount, message: null, raw: j };
    }
    if (res.status >= 400) return { status: 'FAILED', gatewayReference: v.gatewayReference, amount: null, message: (j.error as { message?: string } | undefined)?.message ?? `HTTP ${res.status}`, raw: j };
    if (j.status === 'expired') return { status: 'FAILED', gatewayReference: v.gatewayReference, amount, message: 'Checkout session expired', raw: j };
    return { status: 'PENDING', gatewayReference: v.gatewayReference, amount, message: String(j.payment_status ?? j.status ?? ''), raw: j };
  }

  async parseWebhook(rawBody: string, headers: Record<string, string | string[] | undefined>): Promise<WebhookEvent | null> {
    const secret = this.conf().values.webhookSecret;
    if (!secret) throw new AppError('PAYMENT_GATEWAY_NOT_CONFIGURED', 'Stripe webhook secret is not configured');
    if (!verifyStripeSignature(rawBody, headerOf(headers, 'stripe-signature'), secret)) throw new AppError('UNAUTHORIZED', 'Invalid webhook signature');
    const event = JSON.parse(rawBody) as { type?: string; data?: { object?: { client_reference_id?: string; metadata?: Record<string, string> } } };
    if (!event.type || !HANDLED_EVENTS.has(event.type)) return null;
    const obj = event.data?.object;
    return { eventType: event.type, merchantReference: obj?.client_reference_id ?? obj?.metadata?.merchant_reference ?? null };
  }
}

/** Debit / credit card on a card-only Stripe Checkout page. Shares the Stripe account's credentials. */
export class BankCardGateway extends StripeGateway {
  readonly code = 'bankcard';
  readonly displayName = 'Bank Card';
  protected cardOnly = true;

  /** The card networks an admin lists for display (Visa, Mastercard, …). */
  networks(): string[] {
    const n = this.conf().common.networks;
    return Array.isArray(n) ? n : [];
  }
}
