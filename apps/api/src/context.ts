import type { Env } from './config/env';
import { buildAirlineRegistry, type AirlineRegistry } from './integrations/airlines/registry';
import { SmtpMailer, type IMailer } from './integrations/notifications/mailer';
import { buildPaymentRegistry, type PaymentRegistry } from './integrations/payments/registry';

export interface AppContext {
  env: Env;
  airlines: AirlineRegistry;
  payments: PaymentRegistry;
  mailer: IMailer;
}

export function buildContext(env: Env, overrides: Partial<AppContext> = {}): AppContext {
  return {
    env,
    airlines: overrides.airlines ?? buildAirlineRegistry(env),
    payments: overrides.payments ?? buildPaymentRegistry(env),
    mailer: overrides.mailer ?? new SmtpMailer(env),
  };
}
