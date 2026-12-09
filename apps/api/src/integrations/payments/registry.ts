import type { Env } from '../../config/env';
import { AppError } from '../../core/errors';
import { DevGateway } from './dev.gateway';
import { EsewaGateway } from './esewa.gateway';
import { KhaltiGateway } from './khalti.gateway';
import type { IPaymentGateway } from './types';

/**
 * Payment gateway registry. Fonepay / bank gateways: implement IPaymentGateway and register here
 * once merchant onboarding provides their API specification.
 */
export class PaymentRegistry {
  private readonly gateways = new Map<string, IPaymentGateway>();
  register(g: IPaymentGateway) {
    this.gateways.set(g.code, g);
    return this;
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
  /** Configured gateways, optionally only those able to charge `currency`. */
  available(currency?: string): IPaymentGateway[] {
    return [...this.gateways.values()].filter((g) => g.isConfigured() && (!currency || g.currencies.includes(currency.toUpperCase())));
  }
  all(): IPaymentGateway[] {
    return [...this.gateways.values()];
  }
}

export function buildPaymentRegistry(cfg: Env): PaymentRegistry {
  const r = new PaymentRegistry();
  const enabled = new Set(cfg.PAYMENT_GATEWAYS);
  if (enabled.has('esewa')) r.register(new EsewaGateway(cfg));
  if (enabled.has('khalti')) r.register(new KhaltiGateway(cfg));
  if (cfg.DEV_PAYMENT_GATEWAY_ENABLED && cfg.NODE_ENV !== 'production') r.register(new DevGateway(cfg));
  return r;
}
