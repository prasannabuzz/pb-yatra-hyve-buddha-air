import type { Env } from '../../config/env';
import { AppError } from '../../core/errors';
import { ConnectIpsGateway } from './connectips.gateway';
import { DevGateway } from './dev.gateway';
import { EsewaGateway } from './esewa.gateway';
import { KhaltiGateway } from './khalti.gateway';
import { PayPalGateway } from './paypal.gateway';
import { PaymentSettings } from './settings';
import { BankCardGateway, StripeGateway } from './stripe.gateway';
import type { IPaymentGateway } from './types';

/**
 * Payment gateway registry. Every real gateway is always registered; whether customers are offered it is
 * decided by the admin-managed settings (enabled + credentials complete) via `isConfigured()`.
 */
export class PaymentRegistry {
  private readonly gateways = new Map<string, IPaymentGateway>();
  constructor(readonly settings: PaymentSettings) {}
  register(g: IPaymentGateway) {
    this.gateways.set(g.code, g);
    return this;
  }
  /** Re-read admin settings if the cache is stale (cheap; call before serving payment options). */
  refresh(maxAgeMs?: number) {
    return this.settings.refresh(maxAgeMs);
  }
  get(code: string): IPaymentGateway {
    const g = this.gateways.get(code);
    if (!g || !g.isConfigured()) throw new AppError('PAYMENT_GATEWAY_NOT_CONFIGURED', `Payment method "${code}" is not available`);
    return g;
  }
  /** For verifying existing payments even if the gateway was later disabled. */
  getAny(code: string): IPaymentGateway {
    const g = this.gateways.get(code);
    if (!g) throw new AppError('PAYMENT_GATEWAY_NOT_CONFIGURED', `Payment gateway "${code}" unknown`);
    return g;
  }
  /** Enabled + configured gateways, optionally only those able to charge `currency`. */
  available(currency?: string): IPaymentGateway[] {
    return [...this.gateways.values()].filter((g) => g.isConfigured() && (!currency || g.currencies.includes(currency.toUpperCase())));
  }
  all(): IPaymentGateway[] {
    return [...this.gateways.values()];
  }
}

export function buildPaymentRegistry(cfg: Env): PaymentRegistry {
  const settings = new PaymentSettings(cfg);
  const r = new PaymentRegistry(settings);
  r.register(new EsewaGateway(cfg, settings))
    .register(new KhaltiGateway(cfg, settings))
    .register(new ConnectIpsGateway(cfg, settings))
    .register(new StripeGateway(cfg, settings))
    .register(new PayPalGateway(cfg, settings))
    .register(new BankCardGateway(cfg, settings));
  if (cfg.DEV_PAYMENT_GATEWAY_ENABLED && cfg.NODE_ENV !== 'production') r.register(new DevGateway(cfg));
  return r;
}
