import { eq } from 'drizzle-orm';
import type { Env } from '../../config/env';
import { AppError } from '../../core/errors';
import { decryptSecret, encryptSecret } from '../../core/secret-box';
import { db, schema } from '../../db/client';

/**
 * Payment gateway configuration: field definitions + the admin-managed settings store.
 * DB rows (managed in the admin console) take precedence; eSewa/Khalti fall back to the legacy
 * environment variables when no row exists, so existing deployments keep working.
 */
export type GatewayEnv = 'sandbox' | 'production';
export const GATEWAY_ENVS: readonly GatewayEnv[] = ['sandbox', 'production'];

export interface FieldDef {
  key: string;
  label: string;
  /** `env` fields hold separate sandbox and production values; `common` fields apply to both. */
  scope: 'env' | 'common';
  kind: 'text' | 'secret' | 'pem' | 'select' | 'multiselect';
  required?: boolean;
  help?: string;
  placeholder?: string;
  options?: { value: string; label: string }[];
}

export interface GatewayDef {
  code: string;
  name: string;
  region: 'nepal' | 'international';
  currencies: readonly string[];
  description: string;
  envLabels: Record<GatewayEnv, string>;
  fields: FieldDef[];
  /** Credentials are shared with another gateway (Bank Card runs on the Stripe account). */
  sharesCredentialsWith?: string;
  /** Server-to-server URLs the merchant must register with the provider. */
  registerUrls?: { label: string; path: string }[];
  docsUrl?: string;
}

const NETWORKS = [
  { value: 'visa', label: 'Visa' },
  { value: 'mastercard', label: 'Mastercard' },
  { value: 'unionpay', label: 'UnionPay' },
  { value: 'amex', label: 'American Express' },
  { value: 'jcb', label: 'JCB' },
];

export const GATEWAY_DEFS: Record<string, GatewayDef> = {
  esewa: {
    code: 'esewa',
    name: 'eSewa',
    region: 'nepal',
    currencies: ['NPR'],
    description: 'eSewa wallet — ePay v2 (signed form POST, server-side status check).',
    envLabels: { sandbox: 'UAT (rc-epay.esewa.com.np)', production: 'Production (epay.esewa.com.np)' },
    docsUrl: 'https://developer.esewa.com.np/',
    fields: [
      { key: 'productCode', label: 'Merchant / product code', scope: 'env', kind: 'text', required: true, placeholder: 'EPAYTEST' },
      { key: 'secretKey', label: 'Secret key', scope: 'env', kind: 'secret', required: true, help: 'Signs requests (HMAC-SHA256). UAT secret is published by eSewa; production is issued on onboarding.' },
    ],
  },
  khalti: {
    code: 'khalti',
    name: 'Khalti',
    region: 'nepal',
    currencies: ['NPR'],
    description: 'Khalti ePayment (KPG-2) — hosted checkout with server-side lookup.',
    envLabels: { sandbox: 'Sandbox (dev.khalti.com)', production: 'Production (khalti.com)' },
    docsUrl: 'https://docs.khalti.com/',
    fields: [
      { key: 'publicKey', label: 'Public key', scope: 'env', kind: 'text', help: 'Stored for reference; the hosted checkout flow only needs the secret key.' },
      { key: 'secretKey', label: 'Secret key', scope: 'env', kind: 'secret', required: true, help: 'Live/test secret key from the Khalti merchant dashboard.' },
    ],
  },
  connectips: {
    code: 'connectips',
    name: 'ConnectIPS',
    region: 'nepal',
    currencies: ['NPR'],
    description: 'NCHL ConnectIPS — direct bank debit via signed form POST and server-side validation.',
    envLabels: { sandbox: 'UAT (uat.connectips.com)', production: 'Production (login.connectips.com)' },
    registerUrls: [
      { label: 'Success URL', path: '/api/payments/return/connectips/success' },
      { label: 'Failure URL', path: '/api/payments/return/connectips/failure' },
    ],
    fields: [
      { key: 'merchantId', label: 'Merchant ID', scope: 'env', kind: 'text', required: true },
      { key: 'appId', label: 'App ID', scope: 'env', kind: 'text', required: true, placeholder: 'MER-XXX-APP-1' },
      { key: 'appName', label: 'App name', scope: 'env', kind: 'text', required: true },
      { key: 'password', label: 'API password', scope: 'env', kind: 'secret', required: true, help: 'Basic-auth password for the transaction validation API.' },
      { key: 'privateKey', label: 'Signing private key (PEM)', scope: 'env', kind: 'pem', required: true, help: 'RSA private key extracted from the CREDITOR.pfx file NCHL issues (PKCS#8 or PKCS#1 PEM).' },
    ],
  },
  stripe: {
    code: 'stripe',
    name: 'Stripe',
    region: 'international',
    currencies: ['USD'],
    description: 'Stripe Checkout — hosted payment page for international cards and wallets.',
    envLabels: { sandbox: 'Test mode (sk_test_…)', production: 'Live mode (sk_live_…)' },
    registerUrls: [{ label: 'Webhook endpoint', path: '/api/payments/webhook/stripe' }],
    docsUrl: 'https://stripe.com/docs/payments/checkout',
    fields: [
      { key: 'publishableKey', label: 'Publishable key', scope: 'env', kind: 'text', placeholder: 'pk_test_…', help: 'Public; not needed for hosted Checkout but kept for reference.' },
      { key: 'secretKey', label: 'Secret key', scope: 'env', kind: 'secret', required: true, placeholder: 'sk_test_…' },
      { key: 'webhookSecret', label: 'Webhook signing secret', scope: 'env', kind: 'secret', placeholder: 'whsec_…', help: 'Needed so payments confirm even if the customer closes the browser. Events: checkout.session.completed, checkout.session.expired, checkout.session.async_payment_succeeded / _failed.' },
    ],
  },
  paypal: {
    code: 'paypal',
    name: 'PayPal',
    region: 'international',
    currencies: ['USD'],
    description: 'PayPal Orders v2 — approve on PayPal, captured server-side after verification.',
    envLabels: { sandbox: 'Sandbox (api-m.sandbox.paypal.com)', production: 'Live (api-m.paypal.com)' },
    registerUrls: [{ label: 'Webhook endpoint', path: '/api/payments/webhook/paypal' }],
    docsUrl: 'https://developer.paypal.com/docs/api/orders/v2/',
    fields: [
      { key: 'clientId', label: 'Client ID', scope: 'env', kind: 'text', required: true },
      { key: 'clientSecret', label: 'Client secret', scope: 'env', kind: 'secret', required: true },
      { key: 'webhookId', label: 'Webhook ID', scope: 'env', kind: 'text', help: 'Optional but recommended: lets PayPal confirm payments even if the customer closes the browser. Events: PAYMENT.CAPTURE.COMPLETED / DENIED, CHECKOUT.ORDER.APPROVED.' },
    ],
  },
  bankcard: {
    code: 'bankcard',
    name: 'Bank Card',
    region: 'international',
    currencies: ['USD'],
    description: 'Debit / credit card on a card-only hosted page. Runs on the Stripe account for the selected environment.',
    envLabels: { sandbox: 'Test mode (uses Stripe test keys)', production: 'Live mode (uses Stripe live keys)' },
    sharesCredentialsWith: 'stripe',
    fields: [
      { key: 'provider', label: 'Card processor', scope: 'common', kind: 'select', required: true, options: [{ value: 'stripe', label: 'Stripe (card payments)' }], help: 'Nepal bank acquirers (NIC Asia, Nabil, …) need their own gateway module once onboarding provides the specification.' },
      { key: 'networks', label: 'Accepted card networks', scope: 'common', kind: 'multiselect', required: true, options: NETWORKS, help: 'Shown to customers. Network-level blocking itself is enforced in the processor dashboard (Stripe Radar).' },
    ],
  },
};

export const GATEWAY_ORDER = ['esewa', 'khalti', 'connectips', 'stripe', 'paypal', 'bankcard'] as const;

/* ------------------------------------------------------------------ stored shape */

interface Row {
  enabled: boolean;
  environment: GatewayEnv;
  /** Non-secret values. */
  common: Record<string, string | string[]>;
  sandbox: Record<string, string>;
  production: Record<string, string>;
  /** Decrypted secrets — memory only. */
  secrets: { sandbox: Record<string, string>; production: Record<string, string> };
  source: 'db' | 'env' | 'default';
  updatedAt: Date | null;
  updatedBy: string | null;
}

export interface ResolvedConfig {
  enabled: boolean;
  environment: GatewayEnv;
  /** Active-environment values with secrets merged in. Server-side only. */
  values: Record<string, string>;
  common: Record<string, string | string[]>;
  missing: string[];
  source: Row['source'];
}

const emptyRow = (): Row => ({ enabled: false, environment: 'sandbox', common: {}, sandbox: {}, production: {}, secrets: { sandbox: {}, production: {} }, source: 'default', updatedAt: null, updatedBy: null });

export interface GatewayUpdate {
  enabled?: boolean;
  environment?: GatewayEnv;
  common?: Record<string, string | string[]>;
  /** Per-environment values. A secret left undefined/'' keeps its stored value; `null` clears it. */
  sandbox?: Record<string, string | null>;
  production?: Record<string, string | null>;
}

export class PaymentSettings {
  private rows = new Map<string, Row>();
  private loadedAt = 0;
  constructor(private readonly cfg: Env) {}

  private secretKey() {
    return this.cfg.SETTINGS_ENCRYPTION_KEY ?? this.cfg.ADMIN_JWT_SECRET;
  }

  /** Reload from the database. Safe to call often; callers should prefer `refresh()`. */
  async load() {
    const rows = await db().select().from(schema.paymentGatewaySettings);
    const next = new Map<string, Row>();
    for (const r of rows) {
      const cfg = (r.config ?? {}) as Partial<Pick<Row, 'common' | 'sandbox' | 'production'>>;
      const sec = (r.secrets ?? {}) as Record<GatewayEnv, Record<string, string>>;
      const dec = (m: Record<string, string> | undefined) => Object.fromEntries(Object.entries(m ?? {}).flatMap(([k, v]) => { const d = decryptSecret(v, this.secretKey()); return d ? [[k, d]] : []; }));
      next.set(r.code, {
        enabled: r.enabled,
        environment: r.environment === 'production' ? 'production' : 'sandbox',
        common: cfg.common ?? {},
        sandbox: cfg.sandbox ?? {},
        production: cfg.production ?? {},
        secrets: { sandbox: dec(sec.sandbox), production: dec(sec.production) },
        source: 'db',
        updatedAt: r.updatedAt,
        updatedBy: r.updatedBy,
      });
    }
    this.rows = next;
    this.loadedAt = Date.now();
  }

  /** Cheap staleness guard so config edited on another instance is picked up within `maxAgeMs`. */
  async refresh(maxAgeMs = 10_000) {
    if (Date.now() - this.loadedAt > maxAgeMs) await this.load().catch(() => undefined);
  }

  private row(code: string): Row {
    const stored = this.rows.get(code);
    if (stored) return stored;
    return this.fromEnv(code) ?? emptyRow();
  }

  /** Legacy env-var configuration (eSewa / Khalti) used until an admin saves settings for the gateway. */
  private fromEnv(code: string): Row | null {
    const c = this.cfg;
    const enabled = new Set(c.PAYMENT_GATEWAYS).has(code);
    if (code === 'esewa') {
      const env: GatewayEnv = c.ESEWA_ENV === 'production' ? 'production' : 'sandbox';
      const r = emptyRow();
      r.enabled = enabled;
      r.environment = env;
      r[env] = { productCode: c.ESEWA_PRODUCT_CODE ?? '' };
      r.secrets[env] = c.ESEWA_SECRET_KEY ? { secretKey: c.ESEWA_SECRET_KEY } : {};
      r.source = 'env';
      return r;
    }
    if (code === 'khalti') {
      const env: GatewayEnv = c.KHALTI_ENV === 'production' ? 'production' : 'sandbox';
      const r = emptyRow();
      r.enabled = enabled;
      r.environment = env;
      r.secrets[env] = c.KHALTI_SECRET_KEY ? { secretKey: c.KHALTI_SECRET_KEY } : {};
      r.source = 'env';
      return r;
    }
    return null;
  }

  private valuesOf(code: string, env: GatewayEnv): Record<string, string> {
    const r = this.row(code);
    const def = GATEWAY_DEFS[code];
    const out: Record<string, string> = {};
    for (const f of def.fields) {
      if (f.scope !== 'env') continue;
      const v = f.kind === 'secret' || f.kind === 'pem' ? r.secrets[env][f.key] : r[env][f.key];
      if (typeof v === 'string' && v.trim()) out[f.key] = v.trim();
    }
    return out;
  }

  missingFor(code: string, env: GatewayEnv): string[] {
    const def = GATEWAY_DEFS[code];
    const r = this.row(code);
    const own = def.fields.filter((f) => f.required).flatMap((f) => {
      if (f.scope === 'common') {
        const v = r.common[f.key];
        return (Array.isArray(v) ? v.length : typeof v === 'string' && v.trim()) ? [] : [f.key];
      }
      return this.valuesOf(code, env)[f.key] ? [] : [f.key];
    });
    if (!def.sharesCredentialsWith) return own;
    return [...own, ...this.missingFor(def.sharesCredentialsWith, env).map((k) => `${def.sharesCredentialsWith}.${k}`)];
  }

  resolve(code: string): ResolvedConfig {
    const def = GATEWAY_DEFS[code];
    const r = this.row(code);
    const base = def?.sharesCredentialsWith ?? code;
    return {
      enabled: r.enabled,
      environment: r.environment,
      values: this.valuesOf(base, r.environment),
      common: r.common,
      missing: def ? this.missingFor(code, r.environment) : ['unknown'],
      source: r.source,
    };
  }

  /** Admin view: never contains a secret value — only whether one is set. */
  view(code: string, publicApiUrl: string) {
    const def = GATEWAY_DEFS[code];
    const r = this.row(code);
    const envView = (env: GatewayEnv) => {
      const fields: Record<string, { value: string | null; set: boolean }> = {};
      for (const f of def.fields.filter((x) => x.scope === 'env')) {
        const secret = f.kind === 'secret' || f.kind === 'pem';
        const v = secret ? r.secrets[env][f.key] : r[env][f.key];
        fields[f.key] = { value: secret ? null : (v ?? ''), set: Boolean(v && v.trim()) };
      }
      return { fields, missing: this.missingFor(code, env) };
    };
    const missingActive = this.missingFor(code, r.environment);
    const warnings: string[] = [];
    if (r.enabled && missingActive.length === 0) {
      if (code === 'stripe' && !this.valuesOf('stripe', r.environment).webhookSecret) warnings.push('Webhook signing secret not set — payments confirm only when the customer returns to eYatra.');
      if (code === 'paypal' && !this.valuesOf('paypal', r.environment).webhookId) warnings.push('Webhook ID not set — payments confirm only when the customer returns to eYatra.');
      if (r.environment === 'sandbox') warnings.push('Running in sandbox/test mode — no real money moves.');
    }
    const state = !r.enabled ? 'DISABLED' : missingActive.length ? 'INCOMPLETE' : r.environment === 'production' ? 'LIVE' : 'TEST';
    return {
      code,
      name: def.name,
      region: def.region,
      description: def.description,
      currencies: def.currencies,
      enabled: r.enabled,
      environment: r.environment,
      envLabels: def.envLabels,
      state,
      ready: r.enabled && missingActive.length === 0,
      warnings,
      source: r.source,
      sharesCredentialsWith: def.sharesCredentialsWith ?? null,
      docsUrl: def.docsUrl ?? null,
      registerUrls: (def.registerUrls ?? []).map((u) => ({ label: u.label, url: `${publicApiUrl}${u.path}` })),
      fields: def.fields,
      common: Object.fromEntries(def.fields.filter((f) => f.scope === 'common').map((f) => [f.key, r.common[f.key] ?? (f.kind === 'multiselect' ? [] : '')])),
      sandbox: envView('sandbox'),
      production: envView('production'),
      updatedAt: r.updatedAt,
      updatedBy: r.updatedBy,
    };
  }

  async save(code: string, input: GatewayUpdate, adminId: string): Promise<{ changed: string[] }> {
    const def = GATEWAY_DEFS[code];
    if (!def) throw new AppError('NOT_FOUND', 'Unknown payment gateway');
    const cur = this.row(code);
    const next: Row = {
      ...cur,
      common: { ...cur.common },
      sandbox: { ...cur.sandbox },
      production: { ...cur.production },
      secrets: { sandbox: { ...cur.secrets.sandbox }, production: { ...cur.secrets.production } },
    };
    const errors: Record<string, string> = {};
    const changed: string[] = [];

    if (input.enabled !== undefined && input.enabled !== cur.enabled) changed.push('enabled');
    if (input.environment !== undefined && input.environment !== cur.environment) changed.push('environment');
    next.enabled = input.enabled ?? cur.enabled;
    next.environment = input.environment ?? cur.environment;

    for (const f of def.fields) {
      if (f.scope === 'common') {
        const v = input.common?.[f.key];
        if (v === undefined) continue;
        if (f.kind === 'multiselect') {
          const arr = Array.isArray(v) ? v : [];
          if (arr.some((x) => !f.options?.some((o) => o.value === x))) errors[f.key] = 'Unsupported option';
          else next.common[f.key] = arr;
        } else if (f.kind === 'select') {
          if (typeof v !== 'string' || !f.options?.some((o) => o.value === v)) errors[f.key] = 'Unsupported option';
          else next.common[f.key] = v;
        }
        changed.push(f.key);
        continue;
      }
      for (const env of GATEWAY_ENVS) {
        const raw = input[env]?.[f.key];
        if (raw === undefined) continue;
        const secret = f.kind === 'secret' || f.kind === 'pem';
        if (raw === null) {
          if (secret) delete next.secrets[env][f.key];
          else delete next[env][f.key];
          changed.push(`${env}.${f.key}`);
          continue;
        }
        const v = String(raw).trim();
        if (secret && v === '') continue; // blank secret = keep existing
        const key = `${env}.${f.key}`;
        if (v.length > (f.kind === 'pem' ? 8000 : 400)) errors[key] = 'Value is too long';
        else if (f.kind === 'pem' && !/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]+-----END [A-Z ]*PRIVATE KEY-----/.test(v)) errors[key] = 'Must be a PEM private key (-----BEGIN PRIVATE KEY-----)';
        else if (/[\r\n]/.test(v) && f.kind !== 'pem') errors[key] = 'Must be a single line';
        else {
          if (secret) next.secrets[env][f.key] = v;
          else next[env][f.key] = v;
          changed.push(key);
        }
      }
    }
    // Soft format checks that catch the most common copy/paste mistakes.
    const sk = next.secrets.sandbox.secretKey;
    const pk = next.secrets.production.secretKey;
    if (code === 'stripe' || code === 'bankcard') {
      if (code === 'stripe' && sk && !/^(sk|rk)_test_/.test(sk)) errors['sandbox.secretKey'] = 'Test-mode keys start with sk_test_';
      if (code === 'stripe' && pk && !/^(sk|rk)_live_/.test(pk)) errors['production.secretKey'] = 'Live-mode keys start with sk_live_';
    }
    if (Object.keys(errors).length) throw new AppError('VALIDATION_ERROR', 'Some gateway settings are invalid', { fields: errors });

    this.rows.set(code, next);
    const missing = next.enabled ? this.missingFor(code, next.environment) : [];
    if (missing.length) {
      // Roll back the in-memory edit — enabling an incomplete gateway would expose a broken checkout option.
      if (cur.source === 'db') this.rows.set(code, cur);
      else this.rows.delete(code);
      throw new AppError('VALIDATION_ERROR', `Cannot enable ${def.name} until ${next.environment} credentials are complete`, { fields: Object.fromEntries(missing.map((k) => [`${next.environment}.${k}`, 'Required'])) });
    }

    const encrypt = (m: Record<string, string>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, encryptSecret(v, this.secretKey())]));
    const config = { common: next.common, sandbox: next.sandbox, production: next.production };
    const secrets = { sandbox: encrypt(next.secrets.sandbox), production: encrypt(next.secrets.production) };
    await db()
      .insert(schema.paymentGatewaySettings)
      .values({ code, enabled: next.enabled, environment: next.environment, config, secrets, updatedBy: adminId })
      .onConflictDoUpdate({ target: schema.paymentGatewaySettings.code, set: { enabled: next.enabled, environment: next.environment, config, secrets, updatedBy: adminId, updatedAt: new Date() } });
    await this.load();
    return { changed };
  }

  async remove(code: string) {
    await db().delete(schema.paymentGatewaySettings).where(eq(schema.paymentGatewaySettings.code, code));
    await this.load();
  }
}
