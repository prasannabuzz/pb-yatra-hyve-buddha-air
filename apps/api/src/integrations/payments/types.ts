export interface PaymentInitiationInput {
  merchantReference: string;
  amount: number; // in `currency`
  currency: string;
  bookingReference: string;
  contact: { name: string; email: string; phone: string };
  successUrl: string;
  failureUrl: string;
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

export interface IPaymentGateway {
  readonly code: string;
  readonly displayName: string;
  /**
   * Currencies this gateway can charge. eSewa and Khalti are NPR only; add an international card gateway
   * (Stripe, PayPal, NIC Asia/Fonepay international, …) by implementing this interface with `['USD']`
   * and registering it in registry.ts — checkout then offers it automatically for USD bookings.
   */
  readonly currencies: readonly string[];
  isConfigured(): boolean;
  environment(): string;
  initiate(input: PaymentInitiationInput): Promise<PaymentInitiation>;
  parseCallback(query: Record<string, unknown>): CallbackData;
  /** Server-to-server status check — the only source of truth for payment status. */
  verify(input: VerificationInput): Promise<VerificationResult>;
}
