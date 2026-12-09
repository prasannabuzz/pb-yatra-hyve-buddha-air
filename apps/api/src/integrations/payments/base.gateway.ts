import type { Env } from '../../config/env';
import { AppError } from '../../core/errors';
import type { CallbackData, IPaymentGateway, PaymentInitiation, PaymentInitiationInput, VerificationInput, VerificationResult, WebhookEvent } from './types';
import type { PaymentSettings, ResolvedConfig } from './settings';

/** A gateway whose credentials come from the admin-managed settings store. */
export abstract class ConfiguredGateway implements IPaymentGateway {
  abstract readonly code: string;
  abstract readonly displayName: string;
  abstract readonly currencies: readonly string[];
  constructor(protected readonly cfg: Env, protected readonly settings: PaymentSettings) {}

  protected conf(): ResolvedConfig {
    return this.settings.resolve(this.code);
  }
  /** Required credential values, or a clear error. */
  protected creds(): ResolvedConfig {
    const c = this.conf();
    if (c.missing.length) throw new AppError('PAYMENT_GATEWAY_NOT_CONFIGURED', `${this.displayName} is not configured`);
    return c;
  }
  isConfigured() {
    const c = this.conf();
    return c.enabled && c.missing.length === 0;
  }
  hasCredentials() {
    return this.conf().missing.length === 0;
  }
  environment() {
    return this.conf().environment;
  }

  abstract initiate(input: PaymentInitiationInput): Promise<PaymentInitiation>;
  abstract parseCallback(query: Record<string, unknown>): CallbackData;
  abstract verify(input: VerificationInput): Promise<VerificationResult>;
  parseWebhook?(rawBody: string, headers: Record<string, string | string[] | undefined>): Promise<WebhookEvent | null>;
}

export const headerOf = (h: Record<string, string | string[] | undefined>, name: string): string | undefined => {
  const v = h[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};
