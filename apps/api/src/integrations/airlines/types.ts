import type { ProviderCapabilities } from '@eyatra/shared';

export interface Sector {
  code: string;
  name: string;
  city: string | null;
  country: string | null;
}

export interface SearchQuery {
  origin: string;
  destination: string;
  departureDate: string;
  returnDate?: string | null;
  tripType: 'ONE_WAY' | 'ROUND_TRIP';
  nationality: string;
  adults: number;
  children: number;
  customerId?: string | null;
}

/** Gross fare components for one passenger, as returned by the airline. */
export interface ProviderFare {
  paxType: 'ADULT' | 'CHILD';
  fareCharge: number;
  surcharge: number;
  psc: number;
  /** Tax treatment if the airline states it; otherwise decided by sector config. */
  taxRegime: 'VAT' | 'GST' | null;
  /** What the airline itself quoted (in the offer currency) — kept to cross-check our own Net Fare maths. */
  airlineNetFare?: number | null;
  airlineCommission?: number | null;
}

export interface FlightOffer {
  provider: string;
  providerOfferId: string;
  airlineCode: string;
  airlineName: string;
  flightNumber: string;
  origin: string;
  destination: string;
  departureDate: string;
  departureTime: string | null;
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
  fares: ProviderFare[];
  conditions: string[];
}

export interface SearchResult {
  offers: FlightOffer[];
  /** Items the provider returned that could not be mapped safely (dropped, never guessed). */
  droppedItems: number;
  warnings: string[];
}

export interface ContactDetails {
  name: string;
  email: string;
  phone: string;
}

export interface ReserveRequest {
  bookingId: string;
  providerOfferIds: string[];
  contact: ContactDetails;
  remarks?: string | null;
}

export interface ReserveResult {
  providerReference: string | null;
  pnr: string | null;
  holdExpiresAt: Date | null;
}

export interface IssuePassenger {
  paxType: 'ADULT' | 'CHILD';
  title: string;
  gender: 'MALE' | 'FEMALE';
  firstName: string;
  lastName: string;
  nationality: string;
  royalClubCardNumber?: string | null;
}

export interface IssueRequest {
  bookingId: string;
  providerOfferIds: string[];
  passengers: IssuePassenger[];
  transactionId: string;
  contact: ContactDetails;
  invoiceParty: string;
  panNo?: string | null;
  gatewayId?: string | null;
}

export interface IssuedTicket {
  firstName: string | null;
  lastName: string | null;
  ticketNumber: string | null;
  flightNumber: string | null;
}

export interface IssueResult {
  /** ISSUED only on explicit airline confirmation. PENDING = ambiguous → reconcile, never assume. */
  outcome: 'ISSUED' | 'PENDING' | 'FAILED';
  pnr: string | null;
  tickets: IssuedTicket[];
  message: string | null;
}

export interface FlightStatusItem {
  flightNumber: string | null;
  status: string | null;
  scheduledDeparture: string | null;
  estimatedDeparture: string | null;
  remarks: string | null;
}

export interface InvoiceDocument {
  contentType: string;
  data: Buffer;
  filename: string;
}

export interface IAirlineProvider {
  readonly code: string;
  readonly airlineCode: string;
  readonly airlineName: string;
  readonly capabilities: ProviderCapabilities;
  isConfigured(): boolean;
  environment(): string;
  getSectors(): Promise<Sector[]>;
  search(q: SearchQuery): Promise<SearchResult>;
  reserve(r: ReserveRequest): Promise<ReserveResult>;
  issueTicket(r: IssueRequest): Promise<IssueResult>;
  /** null when the airline has no record of the transaction. */
  lookupTransaction(transactionId: string, bookingId?: string | null): Promise<IssueResult | null>;
  getFlightStatus(from: string, to: string): Promise<FlightStatusItem[]>;
  downloadInvoice(pnr: string, bookingId?: string | null): Promise<InvoiceDocument>;
}
