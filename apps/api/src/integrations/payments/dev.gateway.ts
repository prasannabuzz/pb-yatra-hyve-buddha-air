import type { Env } from '../../config/env';
import { AppError } from '../../core/errors';
import type {
  CallbackData,
  IPaymentGateway,
  PaymentInitiation,
  PaymentInitiationInput,
  VerificationInput,
  VerificationResult,
} from './types';

/**
 * LOCAL DEVELOPMENT ONLY — simulated gateway so the full flow can be exercised without
 * merchant credentials. Refused in production by config validation. Its "server-side" state
 * lives in memory and is only changed by the simulated checkout page served by this API.
 */
export class DevGateway implements IPaymentGateway {
  readonly code = 'dev';
  readonly displayName = 'Test payment (development only)';
  readonly currencies = ['NPR', 'USD'] as const;
  private readonly outcomes = new Map<string, { status: 'SUCCESS' | 'FAILED'; amount: number }>();

  constructor(private readonly cfg: Env) {}

  hasCredentials() {
    return this.isConfigured();
  }
  isConfigured() {
    return this.cfg.DEV_PAYMENT_GATEWAY_ENABLED && this.cfg.NODE_ENV !== 'production';
  }
  environment() {
    return 'simulated';
  }

  async initiate(i: PaymentInitiationInput): Promise<PaymentInitiation> {
    if (!this.isConfigured()) throw new AppError('PAYMENT_GATEWAY_NOT_CONFIGURED', 'Dev gateway disabled');
    const url = new URL(`${this.cfg.PUBLIC_API_URL}/api/payments/dev/checkout/${encodeURIComponent(i.merchantReference)}`);
    url.searchParams.set('amount', String(i.amount));
    url.searchParams.set('currency', i.currency);
    url.searchParams.set('success', i.successUrl);
    url.searchParams.set('failure', i.failureUrl);
    url.searchParams.set('cancel', i.cancelUrl);
    return { kind: 'redirect', url: url.toString(), gatewayReference: `DEV-${i.merchantReference}` };
  }

  /** Called by the simulated checkout page. */
  simulate(merchantReference: string, status: 'SUCCESS' | 'FAILED', amount: number) {
    if (!this.isConfigured()) throw new AppError('FORBIDDEN', 'Dev gateway disabled');
    this.outcomes.set(merchantReference, { status, amount });
  }

  parseCallback(query: Record<string, unknown>): CallbackData {
    return { gatewayReference: null, claimedStatus: typeof query.status === 'string' ? query.status : null, signatureValid: null, raw: query };
  }

  async verify(v: VerificationInput): Promise<VerificationResult> {
    const o = this.outcomes.get(v.merchantReference);
    if (!o) return { status: 'PENDING', gatewayReference: null, amount: null, message: 'Not paid yet', raw: null };
    return { status: o.status, gatewayReference: `DEV-${v.merchantReference}`, amount: o.amount, message: null, raw: o };
  }
}
