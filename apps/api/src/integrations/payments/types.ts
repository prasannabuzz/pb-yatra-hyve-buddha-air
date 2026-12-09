export interface PaymentInitiationInput {
  merchantReference: string;
  amount: number; // in `currency`
  currency: string;
  bookingReference: string;
  contact: { name: string; email: string; phone: string };
  successUrl: string;
  failureUrl: string;
  /** Where the provider sends the customer if they back out of the hosted page. */
  cancelUrl: string;
  bookingId: string;
}

export type PaymentInitiation =
  | { kind: 'redirect'; url: string; gatewayReference: string | null }
  | { kind: 'form'; action: string; method: 'POST'; fields: Record<string, string>; gatewayReference: string | null };

export interface CallbackData {
  /** Gateway reference carried on the callback (e.g. Khalti pidx). Never trusted for status. */
  gatewayReference: string | null;
  /** What the browser claims — logged only. */
  claimedStatus: string | null;
  /** Our merchant reference, for gateways that return to a fixed (registered) URL rather than one carrying it. */
  merchantReference?: string | null;
  /** Signature on callback payload, when the gateway signs it. */
  signatureValid: boolean | null;
  raw: unknown;
}

export interface VerificationInput {
  merchantReference: string;
  gatewayReference: string | null;
  amount: number;
  currency?: string;
  bookingId: string;
}

export interface VerificationResult {
  status: 'SUCCESS' | 'PENDING' | 'FAILED';
  gatewayReference: string | null;
  amount: number | null; // verified amount, in the payment's currency
  message: string | null;
  raw: unknown;
}

export interface WebhookEvent {
  merchantReference: string | null;
  eventType: string;
}

export interface IPaymentGateway {
  readonly code: string;
  readonly displayName: string;
  /**
   * Currencies this gateway can charge. The Nepal wallets/banks are NPR only; the international gateways
   * (Stripe, PayPal, Bank Card) charge USD. Checkout offers a gateway only for bookings in a currency it supports.
   */
  readonly currencies: readonly string[];
  /** Enabled by an admin AND fully configured — i.e. offered to customers. */
  isConfigured(): boolean;
  /** Credentials present (regardless of the admin toggle) — enough to verify payments already started. */
  hasCredentials(): boolean;
  environment(): string;
  initiate(input: PaymentInitiationInput): Promise<PaymentInitiation>;
  parseCallback(query: Record<string, unknown>): CallbackData;
  /** Server-to-server status check — the only source of truth for payment status. */
  verify(input: VerificationInput): Promise<VerificationResult>;
  /**
   * Optional provider-to-server notification (Stripe / PayPal webhooks). Must verify the provider's signature and
   * throw if it is invalid. The result only identifies the payment — status always comes from `verify`.
   */
  parseWebhook?(rawBody: string, headers: Record<string, string | string[] | undefined>): Promise<WebhookEvent | null>;
}
