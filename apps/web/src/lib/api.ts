import type { Airport, BookingSummary, ProviderCapabilities, SearchResponse } from '@eyatra/shared';
import { customerBasename, isDemo } from './mode';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  // Design preview: served by the isolated in-browser mock, never the real API.
  if (isDemo()) {
    const { handleDemoRequest } = await import('../demo/customer-mock');
    return handleDemoRequest<T>(method, url, body);
  }
  let res: Response;
  try {
    res = await fetch(`/api${url}`, {
      method,
      credentials: 'include',
      headers: { 'X-Requested-With': 'eyatra', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'We could not reach eYatra. Check your connection and try again.');
  }
  const json = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) {
    const e = json?.error;
    throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? 'Something went wrong', e?.details);
  }
  return json as T;
}

export interface Meta {
  airlines: { code: string; airlineCode: string; name: string; configured: boolean; environment: string; capabilities: ProviderCapabilities }[];
  paymentMethods: { code: string; name: string; environment: string; currencies?: string[]; networks?: string[] }[];
  nonProduction: boolean;
}

export interface SearchParams {
  origin: string;
  destination: string;
  departureDate: string;
  returnDate?: string | null;
  tripType: 'ONE_WAY' | 'ROUND_TRIP';
  nationality: string;
  adults: number;
  children: number;
  infants: number;
}

export type PaymentInitiation =
  | { kind: 'redirect'; url: string }
  | { kind: 'form'; action: string; method: 'POST'; fields: Record<string, string> };

export const api = {
  meta: () => request<Meta>('GET', '/meta'),
  airports: () => request<{ airports: Airport[] }>('GET', '/airports'),
  search: (p: SearchParams) => request<SearchResponse>('POST', '/flights/search', p),
  flightStatus: (from: string, to: string) =>
    request<{ results: { airline: string; flights: { flightNumber: string | null; status: string | null; scheduledDeparture: string | null; estimatedDeparture: string | null; remarks: string | null }[] }[] }>(
      'GET',
      `/flights/status/${from}/${to}`,
    ),
  createBooking: (body: unknown, idempotencyKey: string) =>
    request<{ booking: BookingSummary; reservationError: { code: string; message: string; details?: any } | null }>('POST', '/bookings', body, {
      'Idempotency-Key': idempotencyKey,
    }),
  booking: (ref: string) => request<{ booking: BookingSummary }>('GET', `/bookings/${ref}`),
  reserve: (ref: string) => request<{ booking: BookingSummary }>('POST', `/bookings/${ref}/reserve`, {}),
  pay: (ref: string, gateway: string) => request<{ paymentId: string; initiation: PaymentInitiation }>('POST', `/bookings/${ref}/payments`, { gateway }),
  verifyPayment: (ref: string) => request<{ booking: BookingSummary }>('POST', `/bookings/${ref}/payments/verify`, {}),
  cancel: (ref: string, reason: string) => request<{ booking: BookingSummary }>('POST', `/bookings/${ref}/cancel`, { reason }),
  lookup: (reference: string, email: string) => request<{ booking: BookingSummary }>('POST', '/bookings/lookup', { reference, email }),
  recent: () => request<{ bookings: BookingSummary[] }>('GET', '/me/recent-bookings'),
  myBookings: () => request<{ bookings: BookingSummary[] }>('GET', '/me/bookings'),
  me: () => request<{ user: { id: string; email: string; fullName: string; phone?: string | null } | null }>('GET', '/auth/me'),
  login: (email: string, password: string) => request<{ user: { fullName: string } }>('POST', '/auth/login', { email, password }),
  register: (b: { email: string; password: string; fullName: string; phone?: string }) => request<{ user: { fullName: string } }>('POST', '/auth/register', b),
  logout: () => request('POST', '/auth/logout', {}),
  forgotPassword: (email: string) => request<{ ok: true; expiresInMinutes: number }>('POST', '/auth/password/forgot', { email }),
  verifyResetCode: (email: string, code: string) => request<{ ok: true }>('POST', '/auth/password/verify', { email, code }),
  resetPassword: (email: string, code: string, password: string) => request<{ ok: true }>('POST', '/auth/password/reset', { email, code, password }),
};

/** Where "Download e-ticket" points: the API's PDF, or the printable demo ticket in preview. */
export const eticketUrl = (ref: string) => (isDemo() ? `${customerBasename()}/ticket/${ref}` : `/api/bookings/${ref}/eticket.pdf`);
export const invoiceUrl = (ref: string) => (isDemo() ? `${customerBasename()}/ticket/${ref}` : `/api/bookings/${ref}/invoice`);

/** Navigate the browser to a gateway (redirect URL or auto-submitted form POST). */
export function goToGateway(i: PaymentInitiation) {
  if (i.kind === 'redirect') {
    window.location.assign(i.url);
    return;
  }
  const form = document.createElement('form');
  form.method = i.method;
  form.action = i.action;
  for (const [k, v] of Object.entries(i.fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = k;
    input.value = v;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}
