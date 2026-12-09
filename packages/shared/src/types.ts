import type { BookingStatus, PaymentStatus } from './booking-status';

export type TripType = 'ONE_WAY' | 'ROUND_TRIP';
export type PaxType = 'ADULT' | 'CHILD' | 'INFANT';

export interface Airport {
  code: string;
  name: string;
  city: string | null;
  country: string | null;
}

export interface ProviderCapabilities {
  roundTrip: boolean;
  infants: boolean;
  holds: boolean;
  fareRevalidation: 'native' | 'research' | 'none';
  cancellation: boolean;
  refund: boolean;
  invoiceDownload: boolean;
  flightStatus: boolean;
  transactionLookup: boolean;
}

/** Fare components per passenger, all amounts in the offer's currency (NPR or USD, 2 decimals). */
export interface FareBreakdown {
  paxType: 'ADULT' | 'CHILD';
  count: number;
  fareCharge: number;
  surcharge: number;
  commission: number;
  vat: number;
  gst: number;
  psc: number;
  netFare: number; // owed to airline per pax
  serviceFee: number; // eYatra fee per pax
  totalPerPax: number; // charged to customer per pax
}

export interface PricedOffer {
  offerId: string;
  provider: string;
  airlineCode: string;
  airlineName: string;
  flightNumber: string;
  origin: string;
  destination: string;
  departureDate: string; // YYYY-MM-DD
  departureTime: string | null; // HH:mm
  arrivalTime: string | null;
  durationMinutes: number | null;
  aircraft: string | null;
  fareClass: string | null;
  fareType: string | null;
  seatsAvailable: number | null;
  refundable: boolean | null;
  baggage: string | null;
  currency: string;
  direction: 'OUTBOUND' | 'INBOUND';
  breakdown: FareBreakdown[];
  totalAmount: number; // all pax
  conditions: string[];
  expiresAt: string;
}

export interface SearchResponse {
  searchId: string;
  tripType: TripType;
  outbound: PricedOffer[];
  inbound: PricedOffer[];
  warnings: string[];
  providerErrors: { provider: string; code: string; message: string }[];
}

export interface PassengerInput {
  paxType: 'ADULT' | 'CHILD';
  title: string;
  firstName: string;
  lastName: string;
  gender: 'MALE' | 'FEMALE';
  nationality: string;
  dateOfBirth?: string | null;
  royalClubCardNumber?: string | null;
}

export interface ContactInput {
  name: string;
  email: string;
  phone: string;
}

export interface BookingSummary {
  reference: string;
  status: BookingStatus;
  statusLabel: string;
  tripType: TripType;
  pnr: string | null;
  totalAmount: number;
  currency: string;
  holdExpiresAt: string | null;
  createdAt: string;
  segments: {
    id: string;
    direction: 'OUTBOUND' | 'INBOUND';
    airlineName: string;
    flightNumber: string;
    origin: string;
    destination: string;
    departureDate: string;
    departureTime: string | null;
    arrivalTime: string | null;
    fareClass: string | null;
  }[];
  passengers: {
    id: string;
    paxType: string;
    title: string;
    firstName: string;
    lastName: string;
    gender: string;
    nationality: string;
    tickets: { segmentId: string; ticketNumber: string | null; status: string }[];
  }[];
  contact: { name: string; email: string; phone: string };
  payments: {
    id: string;
    gateway: string;
    status: PaymentStatus;
    amount: number;
    currency: string;
    reference: string;
    createdAt: string;
    verifiedAt: string | null;
  }[];
  fareBreakdown: FareBreakdown[];
  cancellation: { status: string; reason: string | null; createdAt: string } | null;
  refund: { status: string; amount: number; createdAt: string } | null;
  capabilities: ProviderCapabilities;
  /** True only when the e-ticket email was actually delivered to the mail server. */
  ticketEmailSent: boolean;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}
