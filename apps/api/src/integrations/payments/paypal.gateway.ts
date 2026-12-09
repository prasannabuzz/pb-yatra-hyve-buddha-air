import { AppError } from '../../core/errors';
import { httpRequest } from '../../core/http-client';
import { ConfiguredGateway, headerOf } from './base.gateway';
import type { CallbackData, PaymentInitiation, PaymentInitiationInput, VerificationInput, VerificationResult, WebhookEvent } from './types';

/**
 * PayPal Orders v2. initiate creates an order (intent CAPTURE) and redirects to PayPal's approval page.
 * verify looks the order up and — once the buyer has approved — captures it server-side, so money only
 * moves from a request we made. A verified webhook triggers the same verify. Amounts are USD, 2 decimals.
 */
const BASE = { sandbox: 'https://api-m.sandbox.paypal.com', production: 'https://api-m.paypal.com' };

type Json = Record<string, any>;

export class PayPalGateway extends ConfiguredGateway {
  readonly code = 'paypal';
  readonly displayName = 'PayPal';
  readonly currencies = ['USD'] as const;

  private tokenCache: { token: string; exp: number; key: string } | null = null;

  private base() {
    return BASE[this.conf().environment];
  }

  private async accessToken(bookingId?: string): Promise<string> {
    const c = this.creds();
    const key = `${c.environment}:${c.values.clientId}`;
    if (this.tokenCache && this.tokenCache.key === key && this.tokenCache.exp > Date.now() + 30_000) return this.tokenCache.token;
    const res = await httpRequest<Json>({
      provider: 'paypal',
      operation: 'oauth-token',
      method: 'POST',
      url: `${this.base()}/v1/oauth2/token`,
      headers: { Authorization: `Basic ${Buffer.from(`${c.values.clientId}:${c.values.clientSecret}`).toString('base64')}` },
      form: { grant_type: 'client_credentials' },
      timeoutMs: 15000,
      bookingId,
    });
    const j = res.json ?? {};
    if (res.status >= 400 || typeof j.access_token !== 'string') throw new AppError('PROVIDER_REJECTED', 'PayPal rejected our credentials');
    this.tokenCache = { token: j.access_token, exp: Date.now() + Number(j.expires_in ?? 300) * 1000, key };
    return j.access_token;
  }

  async initiate(i: PaymentInitiationInput): Promise<PaymentInitiation> {
    const token = await this.accessToken(i.bookingId);
    const res = await httpRequest<Json>({
      provider: 'paypal',
      operation: 'payment-initiate',
      method: 'POST',
      url: `${this.base()}/v2/checkout/orders`,
      headers: { Authorization: `Bearer ${token}`, 'PayPal-Request-Id': i.merchantReference },
      body: {
        intent: 'CAPTURE',
        purchase_units: [
          {
            reference_id: i.bookingReference,
            custom_id: i.merchantReference,
            invoice_id: i.merchantReference,
            description: `eYatra flight booking ${i.bookingReference}`,
            amount: { currency_code: i.currency.toUpperCase(), value: i.amount.toFixed(2) },
          },
        ],
        payment_source: {
          paypal: { experience_context: { brand_name: 'eYatra', user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING', return_url: i.successUrl, cancel_url: i.cancelUrl } },
        },
      },
      timeoutMs: 20000,
      bookingId: i.bookingId,
    });
    const j = res.json ?? {};
    const link = (j.links as { rel: string; href: string }[] | undefined)?.find((l) => l.rel === 'payer-action' || l.rel === 'approve');
    if (res.status >= 400 || typeof j.id !== 'string' || !link) throw new AppError('PROVIDER_REJECTED', `PayPal could not start the payment (${res.status})`);
    return { kind: 'redirect', url: link.href, gatewayReference: j.id };
  }

  parseCallback(query: Record<string, unknown>): CallbackData {
    return { gatewayReference: typeof query.token === 'string' ? query.token : null, claimedStatus: typeof query.result === 'string' ? query.result : null, signatureValid: null, raw: query };
  }

  async verify(v: VerificationInput): Promise<VerificationResult> {
    if (!v.gatewayReference) return { status: 'PENDING', gatewayReference: null, amount: null, message: 'No order yet', raw: null };
    const token = await this.accessToken(v.bookingId);
    const auth = { Authorization: `Bearer ${token}` };
    const id = encodeURIComponent(v.gatewayReference);
    const get = await httpRequest<Json>({ provider: 'paypal', operation: 'payment-lookup', method: 'GET', url: `${this.base()}/v2/checkout/orders/${id}`, headers: auth, timeoutMs: 15000, bookingId: v.bookingId, retries: 1 });
    let order = get.json ?? {};
    if (get.status === 404) return { status: 'FAILED', gatewayReference: v.gatewayReference, amount: null, message: 'Order not found', raw: order };
    if (get.status >= 400) return { status: 'PENDING', gatewayReference: v.gatewayReference, amount: null, message: `HTTP ${get.status}`, raw: order };

    if (order.status === 'APPROVED') {
      const cap = await httpRequest<Json>({
        provider: 'paypal',
        operation: 'payment-capture',
        method: 'POST',
        url: `${this.base()}/v2/checkout/orders/${id}/capture`,
        headers: { ...auth, 'PayPal-Request-Id': `${v.merchantReference}-capture` },
        body: {},
        timeoutMs: 20000,
        bookingId: v.bookingId,
      });
      order = cap.json ?? order;
      if (cap.status >= 400 && order.status !== 'COMPLETED') return { status: 'PENDING', gatewayReference: v.gatewayReference, amount: null, message: `Capture HTTP ${cap.status}`, raw: order };
    }
    const capture = (order.purchase_units?.[0]?.payments?.captures as Json[] | undefined)?.[0];
    if (order.status === 'COMPLETED' && capture?.status === 'COMPLETED') {
      const cur = String(capture.amount?.currency_code ?? '').toUpperCase();
      const amount = capture.amount?.value !== undefined ? Number(capture.amount.value) : null;
      if (v.currency && cur && cur !== v.currency.toUpperCase()) return { status: 'FAILED', gatewayReference: v.gatewayReference, amount, message: `Currency mismatch (${cur})`, raw: order };
      return { status: 'SUCCESS', gatewayReference: capture.id ?? v.gatewayReference, amount, message: null, raw: order };
    }
    if (order.status === 'VOIDED' || capture?.status === 'DECLINED' || capture?.status === 'FAILED') return { status: 'FAILED', gatewayReference: v.gatewayReference, amount: null, message: String(capture?.status ?? order.status), raw: order };
    return { status: 'PENDING', gatewayReference: v.gatewayReference, amount: null, message: String(capture?.status ?? order.status ?? ''), raw: order };
  }

  async parseWebhook(rawBody: string, headers: Record<string, string | string[] | undefined>): Promise<WebhookEvent | null> {
    const webhookId = this.conf().values.webhookId;
    if (!webhookId) throw new AppError('PAYMENT_GATEWAY_NOT_CONFIGURED', 'PayPal webhook ID is not configured');
    const event = JSON.parse(rawBody) as Json;
    const token = await this.accessToken();
    const res = await httpRequest<Json>({
      provider: 'paypal',
      operation: 'webhook-verify',
      method: 'POST',
      url: `${this.base()}/v1/notifications/verify-webhook-signature`,
      headers: { Authorization: `Bearer ${token}` },
      body: {
        auth_algo: headerOf(headers, 'paypal-auth-algo'),
        cert_url: headerOf(headers, 'paypal-cert-url'),
        transmission_id: headerOf(headers, 'paypal-transmission-id'),
        transmission_sig: headerOf(headers, 'paypal-transmission-sig'),
        transmission_time: headerOf(headers, 'paypal-transmission-time'),
        webhook_id: webhookId,
        webhook_event: event,
      },
      timeoutMs: 15000,
    });
    if (res.json?.verification_status !== 'SUCCESS') throw new AppError('UNAUTHORIZED', 'Invalid webhook signature');
    const type = String(event.event_type ?? '');
    if (!/^(PAYMENT\.CAPTURE\.|CHECKOUT\.ORDER\.)/.test(type)) return null;
    return { eventType: type, merchantReference: event.resource?.custom_id ?? event.resource?.purchase_units?.[0]?.custom_id ?? null };
  }
}
