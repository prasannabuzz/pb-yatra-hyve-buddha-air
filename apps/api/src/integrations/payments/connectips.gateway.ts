import { createSign } from 'node:crypto';
import { AppError } from '../../core/errors';
import { httpRequest } from '../../core/http-client';
import { ConfiguredGateway } from './base.gateway';
import type { CallbackData, PaymentInitiation, PaymentInitiationInput, VerificationInput, VerificationResult } from './types';

/**
 * NCHL ConnectIPS e-commerce gateway.
 *  - initiate: auto-submitted form POST to the login page, with an RSA-SHA256 `TOKEN` over the transaction fields.
 *  - return:   the customer comes back to the Success / Failure URL registered with NCHL carrying `TXNID`.
 *  - verify:   POST validatetxn (HTTP Basic appId:password, signed body) — the only source of truth.
 * Amounts are in paisa. The signing key is the private key from the CREDITOR.pfx NCHL issues, as PEM.
 */
const HOSTS = {
  sandbox: { login: 'https://uat.connectips.com:7443/connectipswebgw/loginpage', validate: 'https://uat.connectips.com:7443/connectipswebws/api/creditor/validatetxn' },
  production: { login: 'https://login.connectips.com/connectipswebgw/loginpage', validate: 'https://login.connectips.com/connectipswebws/api/creditor/validatetxn' },
};

export function connectIpsToken(privateKeyPem: string, message: string): string {
  return createSign('RSA-SHA256').update(message).sign(privateKeyPem, 'base64');
}

/** ConnectIPS wants dd-MM-yyyy in Nepal time. */
export function connectIpsDate(d = new Date()): string {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
  return p.replace(/\//g, '-');
}

export class ConnectIpsGateway extends ConfiguredGateway {
  readonly code = 'connectips';
  readonly displayName = 'ConnectIPS';
  readonly currencies = ['NPR'] as const;

  async initiate(i: PaymentInitiationInput): Promise<PaymentInitiation> {
    const c = this.creds();
    const f = {
      MERCHANTID: c.values.merchantId,
      APPID: c.values.appId,
      APPNAME: c.values.appName,
      TXNID: i.merchantReference,
      TXNDATE: connectIpsDate(),
      TXNCRNCY: 'NPR',
      TXNAMT: String(Math.round(i.amount * 100)),
      REFERENCEID: i.merchantReference,
      REMARKS: `eYatra ${i.bookingReference}`,
      PARTICULARS: `eYatra flight ${i.bookingReference}`,
    };
    const message = Object.entries(f).map(([k, v]) => `${k}=${v}`).join(',') + ',TOKEN=TOKEN';
    let TOKEN: string;
    try {
      TOKEN = connectIpsToken(c.values.privateKey, message);
    } catch {
      throw new AppError('PAYMENT_GATEWAY_NOT_CONFIGURED', 'ConnectIPS signing key is invalid');
    }
    return { kind: 'form', action: HOSTS[c.environment].login, method: 'POST', fields: { ...f, TOKEN }, gatewayReference: null };
  }

  parseCallback(query: Record<string, unknown>): CallbackData {
    const txn = typeof query.TXNID === 'string' ? query.TXNID : typeof query.txnid === 'string' ? query.txnid : null;
    return { merchantReference: txn, gatewayReference: null, claimedStatus: typeof query.result === 'string' ? query.result : null, signatureValid: null, raw: query };
  }

  async verify(v: VerificationInput): Promise<VerificationResult> {
    const c = this.creds();
    const txnAmt = Math.round(v.amount * 100);
    const token = connectIpsToken(c.values.privateKey, `MERCHANTID=${c.values.merchantId},APPID=${c.values.appId},REFERENCEID=${v.merchantReference},TXNAMT=${txnAmt}`);
    const res = await httpRequest<Record<string, unknown>>({
      provider: 'connectips',
      operation: 'payment-validate',
      method: 'POST',
      url: HOSTS[c.environment].validate,
      headers: { Authorization: `Basic ${Buffer.from(`${c.values.appId}:${c.values.password}`).toString('base64')}` },
      body: { merchantId: c.values.merchantId, appId: c.values.appId, referenceId: v.merchantReference, txnAmt, token },
      timeoutMs: 20000,
      bookingId: v.bookingId,
      retries: 1,
    });
    const j = res.json ?? {};
    const status = String(j.status ?? '').toUpperCase();
    const desc = String(j.statusDesc ?? '');
    const amount = j.txnAmt !== undefined && j.txnAmt !== null ? Number(j.txnAmt) / 100 : null;
    if (status === 'SUCCESS') return { status: 'SUCCESS', gatewayReference: v.merchantReference, amount: amount ?? v.amount, message: null, raw: j };
    // "Not found" just means the customer has not paid yet — keep waiting rather than failing the attempt.
    if (res.status >= 400 || !status || /not.?found|no record|does not exist|not.?exist/i.test(desc)) return { status: 'PENDING', gatewayReference: null, amount: null, message: desc || `HTTP ${res.status}`, raw: j };
    return { status: 'FAILED', gatewayReference: null, amount, message: desc || status, raw: j };
  }
}
