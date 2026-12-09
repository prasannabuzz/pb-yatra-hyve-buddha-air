import { createHmac, timingSafeEqual } from 'node:crypto';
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

/**
 * eSewa ePay v2 (form POST + HMAC-SHA256 signature, server-side status check).
 * UAT and production hosts per eSewa developer documentation.
 */
const HOSTS = {
  uat: { form: 'https://rc-epay.esewa.com.np/api/epay/main/v2/form', status: 'https://rc.esewa.com.np/api/epay/transaction/status/' },
  production: { form: 'https://epay.esewa.com.np/api/epay/main/v2/form', status: 'https://epay.esewa.com.np/api/epay/transaction/status/' },
};

export const formatEsewaAmount = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function esewaSignature(secret: string, fields: Record<string, string>, signedFieldNames: string): string {
  const message = signedFieldNames
    .split(',')
    .map((f) => `${f}=${fields[f] ?? ''}`)
    .join(',');
  return createHmac('sha256', secret).update(message).digest('base64');
}

export class EsewaGateway implements IPaymentGateway {
  readonly code = 'esewa';
  readonly displayName = 'eSewa';
  readonly currencies = ['NPR'] as const;
  constructor(private readonly cfg: Env) {}

  isConfigured() {
    return Boolean(this.cfg.ESEWA_PRODUCT_CODE && this.cfg.ESEWA_SECRET_KEY);
  }
  environment() {
    return this.cfg.ESEWA_ENV;
  }
  private hosts() {
    return HOSTS[this.cfg.ESEWA_ENV];
  }

  async initiate(i: PaymentInitiationInput): Promise<PaymentInitiation> {
    if (!this.isConfigured()) throw new AppError('PAYMENT_GATEWAY_NOT_CONFIGURED', 'eSewa is not configured');
    const amount = formatEsewaAmount(i.amount);
    const fields: Record<string, string> = {
      amount,
      tax_amount: '0',
      total_amount: amount,
      transaction_uuid: i.merchantReference,
      product_code: this.cfg.ESEWA_PRODUCT_CODE!,
      product_service_charge: '0',
      product_delivery_charge: '0',
      success_url: i.successUrl,
      failure_url: i.failureUrl,
      signed_field_names: 'total_amount,transaction_uuid,product_code',
    };
    fields.signature = esewaSignature(this.cfg.ESEWA_SECRET_KEY!, fields, fields.signed_field_names);
    return { kind: 'form', action: this.hosts().form, method: 'POST', fields, gatewayReference: null };
  }

  parseCallback(query: Record<string, unknown>): CallbackData {
    const data = typeof query.data === 'string' ? query.data : null;
    if (!data) return { gatewayReference: null, claimedStatus: null, signatureValid: null, raw: query };
    try {
      const decoded = JSON.parse(Buffer.from(data, 'base64').toString('utf8')) as Record<string, string>;
      let signatureValid: boolean | null = null;
      if (decoded.signed_field_names && decoded.signature && this.cfg.ESEWA_SECRET_KEY) {
        const expected = esewaSignature(this.cfg.ESEWA_SECRET_KEY, decoded, decoded.signed_field_names);
        const a = Buffer.from(expected);
        const b = Buffer.from(decoded.signature);
        signatureValid = a.length === b.length && timingSafeEqual(a, b);
      }
      return {
        gatewayReference: decoded.transaction_code ?? null,
        claimedStatus: decoded.status ?? null,
        signatureValid,
        raw: decoded,
      };
    } catch {
      return { gatewayReference: null, claimedStatus: null, signatureValid: false, raw: query };
    }
  }

  async verify(v: VerificationInput): Promise<VerificationResult> {
    if (!this.isConfigured()) throw new AppError('PAYMENT_GATEWAY_NOT_CONFIGURED', 'eSewa is not configured');
    const url = new URL(this.hosts().status);
    url.searchParams.set('product_code', this.cfg.ESEWA_PRODUCT_CODE!);
    url.searchParams.set('total_amount', formatEsewaAmount(v.amount));
    url.searchParams.set('transaction_uuid', v.merchantReference);
    const res = await httpRequest<Record<string, unknown>>({
      provider: 'esewa',
      operation: 'payment-status',
      method: 'GET',
      url: url.toString(),
      timeoutMs: 15000,
      bookingId: v.bookingId,
      retries: 1,
    });
    const j = res.json ?? {};
    const status = String(j.status ?? '').toUpperCase();
    const amount = j.total_amount !== undefined ? Number(j.total_amount) : null;
    const ref = (j.ref_id as string | undefined) ?? v.gatewayReference;
    if (status === 'COMPLETE') return { status: 'SUCCESS', gatewayReference: ref ?? null, amount, message: null, raw: j };
    if (status === 'PENDING' || status === 'AMBIGUOUS') return { status: 'PENDING', gatewayReference: ref ?? null, amount, message: status, raw: j };
    return { status: 'FAILED', gatewayReference: ref ?? null, amount, message: status || `HTTP ${res.status}`, raw: j };
  }
}
