import type { Env } from '../../config/env';
import { AppError } from '../../core/errors';
import { httpRequest } from '../../core/http-client';
import type {
  CallbackData,
  IPaymentGateway,
  PaymentInitiation,
  PaymentInitiationInput,
  VerificationInput,
  VerificationResult,
} from './types';

/** Khalti ePayment (KPG-2): initiate → redirect to payment_url → lookup by pidx. Amounts in paisa. */
const BASE = { sandbox: 'https://dev.khalti.com/api/v2', production: 'https://khalti.com/api/v2' };

export class KhaltiGateway implements IPaymentGateway {
  readonly code = 'khalti';
  readonly displayName = 'Khalti';
  readonly currencies = ['NPR'] as const;
  constructor(private readonly cfg: Env) {}

  isConfigured() {
    return Boolean(this.cfg.KHALTI_SECRET_KEY);
  }
  environment() {
    return this.cfg.KHALTI_ENV;
  }
  private headers() {
    return { Authorization: `Key ${this.cfg.KHALTI_SECRET_KEY}` };
  }

  async initiate(i: PaymentInitiationInput): Promise<PaymentInitiation> {
    if (!this.isConfigured()) throw new AppError('PAYMENT_GATEWAY_NOT_CONFIGURED', 'Khalti is not configured');
    const res = await httpRequest<Record<string, unknown>>({
      provider: 'khalti',
      operation: 'payment-initiate',
      method: 'POST',
      url: `${BASE[this.cfg.KHALTI_ENV]}/epayment/initiate/`,
      headers: this.headers(),
      body: {
        return_url: i.successUrl,
        website_url: this.cfg.PUBLIC_WEB_URL,
        amount: Math.round(i.amount * 100),
        purchase_order_id: i.merchantReference,
        purchase_order_name: `eYatra booking ${i.bookingReference}`,
        customer_info: { name: i.contact.name, email: i.contact.email, phone: i.contact.phone },
      },
      timeoutMs: 15000,
      bookingId: i.bookingId,
    });
    const j = res.json ?? {};
    if (res.status >= 400 || typeof j.payment_url !== 'string' || typeof j.pidx !== 'string') {
      throw new AppError('PROVIDER_REJECTED', `Khalti could not start the payment (${res.status})`);
    }
    return { kind: 'redirect', url: j.payment_url, gatewayReference: j.pidx };
  }

  parseCallback(query: Record<string, unknown>): CallbackData {
    return {
      gatewayReference: typeof query.pidx === 'string' ? query.pidx : null,
      claimedStatus: typeof query.status === 'string' ? query.status : null,
      signatureValid: null,
      raw: query,
    };
  }

  async verify(v: VerificationInput): Promise<VerificationResult> {
    if (!this.isConfigured()) throw new AppError('PAYMENT_GATEWAY_NOT_CONFIGURED', 'Khalti is not configured');
    if (!v.gatewayReference) return { status: 'PENDING', gatewayReference: null, amount: null, message: 'No pidx yet', raw: null };
    const res = await httpRequest<Record<string, unknown>>({
      provider: 'khalti',
      operation: 'payment-lookup',
      method: 'POST',
      url: `${BASE[this.cfg.KHALTI_ENV]}/epayment/lookup/`,
      headers: this.headers(),
      body: { pidx: v.gatewayReference },
      timeoutMs: 15000,
      bookingId: v.bookingId,
      retries: 1,
    });
    const j = res.json ?? {};
    const status = String(j.status ?? '');
    const amount = typeof j.total_amount === 'number' ? j.total_amount / 100 : null;
    if (status === 'Completed') return { status: 'SUCCESS', gatewayReference: v.gatewayReference, amount, message: null, raw: j };
    if (status === 'Pending' || status === 'Initiated') return { status: 'PENDING', gatewayReference: v.gatewayReference, amount, message: status, raw: j };
    return { status: 'FAILED', gatewayReference: v.gatewayReference, amount, message: status || `HTTP ${res.status}`, raw: j };
  }
}
