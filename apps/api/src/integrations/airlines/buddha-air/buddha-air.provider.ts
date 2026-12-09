import { createHmac } from 'node:crypto';
import type { ProviderCapabilities } from '@eyatra/shared';
import type { Env } from '../../../config/env';
import { AppError } from '../../../core/errors';
import { httpRequest, recordInvalidResponse } from '../../../core/http-client';
import { logger } from '../../../core/logger';
import type {
  FlightStatusItem,
  IAirlineProvider,
  InvoiceDocument,
  IssueRequest,
  IssueResult,
  ReserveRequest,
  ReserveResult,
  SearchQuery,
  SearchResult,
  Sector,
} from '../types';
import {
  explicitError,
  extractInvoiceRef,
  mapFlightStatus,
  mapIssue,
  mapReserve,
  mapSearch,
  mapSectors,
} from './buddha-air.mapper';

const P = '/api/v1/json/external';

/** Endpoints exactly as documented in ReservationApisV2.json. */
export const BUDDHA_AIR_PATHS = {
  sectors: `${P}/sectors`,
  search: `${P}/flight-search`,
  reserve: `${P}/flight-reserve`,
  issue: `${P}/issue_ticket`,
  lookup: (id: string) => `${P}/lookup/transaction/${encodeURIComponent(id)}`,
  status: (from: string, to: string) => `${P}/flight-status/sector-pair/${encodeURIComponent(from)}/${encodeURIComponent(to)}`,
  invoice: (pnr: string) => `${P}/download-invoice/pnr/${encodeURIComponent(pnr)}`,
};

/** Sectors Buddha Air lists but rejects in searches ("Sector pair does not exist") — never offered as airports. */
const NON_ROUTE_SECTORS = new Set(['CHT']);

export class BuddhaAirProvider implements IAirlineProvider {
  readonly code = 'buddha-air';
  readonly airlineCode = 'U4';
  readonly airlineName = 'Buddha Air';
  readonly capabilities: ProviderCapabilities = {
    roundTrip: true,
    infants: false, // no infant field in Flight Search / Issue Ticket
    holds: true,
    fareRevalidation: 'research', // no quote endpoint; we re-run search
    cancellation: false, // not in API
    refund: false, // not in API
    invoiceDownload: true,
    flightStatus: true,
    transactionLookup: true,
  };

  constructor(private readonly cfg: Env) {}

  isConfigured(): boolean {
    const c = this.cfg;
    return Boolean(c.BUDDHA_AIR_ENABLED && c.BUDDHA_AIR_BASE_URL && c.BUDDHA_AIR_USERNAME && c.BUDDHA_AIR_PASSWORD && c.BUDDHA_AIR_AGENCY_ID);
  }

  environment(): string {
    return this.cfg.BUDDHA_AIR_ENV;
  }

  private base(): string {
    if (!this.isConfigured()) {
      throw new AppError(
        'PROVIDER_NOT_CONFIGURED',
        'Buddha Air is not configured. Set BUDDHA_AIR_BASE_URL, BUDDHA_AIR_USERNAME, BUDDHA_AIR_PASSWORD and BUDDHA_AIR_AGENCY_ID.',
      );
    }
    return this.cfg.BUDDHA_AIR_BASE_URL!.replace(/\/+$/, '');
  }

  /** X-SIGNATURE / X-TIMESTAMP appear in the Postman collection only; algorithm undocumented → opt-in. */
  private signedHeaders(rawBody: string): Record<string, string> {
    if (this.cfg.BUDDHA_AIR_SIGNING_MODE === 'none') return {};
    if (!this.cfg.BUDDHA_AIR_SIGNING_SECRET) {
      throw new AppError('PROVIDER_NOT_CONFIGURED', 'BUDDHA_AIR_SIGNING_SECRET is required when signing is enabled');
    }
    const ts = Math.floor(Date.now() / 1000).toString();
    const payload = this.cfg.BUDDHA_AIR_SIGNING_PAYLOAD === 'body' ? rawBody : `${ts}${rawBody}`;
    const sig = createHmac('sha256', this.cfg.BUDDHA_AIR_SIGNING_SECRET).update(payload).digest('hex');
    return { 'X-SIGNATURE': sig, 'X-TIMESTAMP': ts };
  }

  private rejectIfError(json: unknown, operation: string) {
    const err = explicitError(json);
    if (err) throw new AppError('PROVIDER_REJECTED', `Buddha Air: ${err}`, { operation });
  }

  async getSectors(): Promise<Sector[]> {
    const res = await httpRequest({
      provider: this.code,
      operation: 'sectors',
      method: 'GET',
      url: this.base() + BUDDHA_AIR_PATHS.sectors,
      timeoutMs: this.cfg.BUDDHA_AIR_TIMEOUT_MS,
      retries: 1,
    });
    if (res.status >= 400) throw new AppError('PROVIDER_UNAVAILABLE', `Buddha Air sectors failed (${res.status})`);
    this.rejectIfError(res.json, 'sectors');
    const sectors = mapSectors(res.json).filter((s) => !NON_ROUTE_SECTORS.has(s.code));
    if (sectors.length === 0) {
      await recordInvalidResponse(this.code, 'sectors', 'No sectors could be mapped from response');
      throw new AppError('PROVIDER_INVALID_RESPONSE', 'Buddha Air returned no usable sectors');
    }
    return sectors;
  }

  async search(q: SearchQuery): Promise<SearchResult> {
    const body: Record<string, unknown> = {
      username: this.cfg.BUDDHA_AIR_USERNAME,
      password: this.cfg.BUDDHA_AIR_PASSWORD,
      agency_id: this.cfg.BUDDHA_AIR_AGENCY_ID,
      sector_from: q.origin,
      sector_to: q.destination,
      departure_date: q.departureDate,
      trip_type: q.tripType === 'ROUND_TRIP' ? 'R' : 'O',
      nationality: q.nationality,
      no_of_adult: q.adults,
      no_of_child: q.children,
    };
    if (q.tripType === 'ROUND_TRIP') body.return_date = q.returnDate;
    if (q.customerId) body.customer_id = q.customerId;
    const url = this.base() + BUDDHA_AIR_PATHS.search;
    const rawBody = JSON.stringify(body);
    const res = await httpRequest({
      provider: this.code,
      operation: 'flight-search',
      method: 'POST',
      url,
      rawBody,
      headers: this.signedHeaders(rawBody),
      timeoutMs: this.cfg.BUDDHA_AIR_TIMEOUT_MS,
      retries: 1, // search is read-only
    });
    const failure = res.status >= 400 ? (explicitError(res.json) ?? `HTTP ${res.status}`) : explicitError(res.json);
    // "No flights found" is Buddha Air's way of saying the day has no flights — an empty result, not a failure.
    if (failure && /no flights? (found|available)/i.test(failure)) return { offers: [], droppedItems: 0, warnings: [] };
    if (failure && /invalid (username|password|credentials)|agency/i.test(failure)) {
      // A configuration problem on our side — don't show credential details to customers.
      logger.error({ failure }, 'Buddha Air rejected the configured credentials');
      throw new AppError('PROVIDER_UNAVAILABLE', 'Flight search is temporarily unavailable. Please try again shortly.');
    }
    if (failure) throw new AppError('PROVIDER_REJECTED', `Buddha Air search failed: ${failure}`);
    const mapped = mapSearch(res.json, q, { code: this.airlineCode, name: this.airlineName, provider: this.code });
    const warnings: string[] = [];
    if (mapped.dropped > 0) {
      const summary = [...new Set(mapped.reasons)].join('; ');
      logger.warn({ dropped: mapped.dropped, summary }, 'Buddha Air search items dropped by mapper');
      await recordInvalidResponse(this.code, 'flight-search', `${mapped.dropped} item(s) unmappable: ${summary}`);
      warnings.push(`${mapped.dropped} flight option(s) could not be displayed safely.`);
    }
    return { offers: mapped.offers, droppedItems: mapped.dropped, warnings };
  }

  async reserve(r: ReserveRequest): Promise<ReserveResult> {
    const res = await httpRequest({
      provider: this.code,
      operation: 'flight-reserve',
      method: 'POST',
      url: this.base() + BUDDHA_AIR_PATHS.reserve,
      body: {
        flight_search_id: r.providerOfferIds,
        mobile_no: r.contact.phone,
        email: r.contact.email,
        contact_name: r.contact.name,
        remarks: r.remarks ?? null,
      },
      timeoutMs: this.cfg.BUDDHA_AIR_TIMEOUT_MS,
      bookingId: r.bookingId,
      retries: 0,
    });
    if (res.status >= 400) {
      const msg = explicitError(res.json) ?? `HTTP ${res.status}`;
      throw new AppError('FLIGHT_UNAVAILABLE', `Buddha Air could not hold the seat: ${msg}`);
    }
    const err = explicitError(res.json);
    if (err) throw new AppError('FLIGHT_UNAVAILABLE', `Buddha Air could not hold the seat: ${err}`);
    return mapReserve(res.json);
  }

  private genderValue(g: 'MALE' | 'FEMALE') {
    if (this.cfg.BUDDHA_AIR_GENDER_FORMAT === 'letter') return g === 'MALE' ? 'M' : 'F';
    return g === 'MALE' ? 'Male' : 'Female';
  }

  async issueTicket(r: IssueRequest): Promise<IssueResult> {
    const body = {
      flight_search_id: r.providerOfferIds,
      passengers: r.passengers.map((p) => ({
        pax_type: p.paxType,
        title: p.title,
        gender: this.genderValue(p.gender),
        first_name: p.firstName,
        last_name: p.lastName,
        nationality: p.nationality,
        remarks: null,
        royal_club_card_number: p.royalClubCardNumber ?? '',
      })),
      transaction_id: r.transactionId,
      invoice_party: r.invoiceParty,
      pan_no: r.panNo ?? '',
      contact_name: r.contact.name,
      contact_phone: r.contact.phone,
      contact_email: r.contact.email,
      gateway_id: r.gatewayId ?? '',
    };
    let res;
    try {
      res = await httpRequest({
        provider: this.code,
        operation: 'issue-ticket',
        method: 'POST',
        url: this.base() + BUDDHA_AIR_PATHS.issue,
        body,
        timeoutMs: this.cfg.BUDDHA_AIR_TIMEOUT_MS,
        bookingId: r.bookingId,
        retries: 0, // NEVER retry: billing happens here. Reconcile via lookup instead.
      });
    } catch (e) {
      if (e instanceof AppError && (e.code === 'PROVIDER_TIMEOUT' || e.code === 'PROVIDER_UNAVAILABLE' || e.code === 'PROVIDER_INVALID_RESPONSE')) {
        // Outcome unknown — the airline may have issued. Must reconcile.
        return { outcome: 'PENDING', pnr: null, tickets: [], message: e.message };
      }
      throw e;
    }
    if (res.status >= 400 && res.status < 500) {
      return { outcome: 'FAILED', pnr: null, tickets: [], message: explicitError(res.json) ?? `HTTP ${res.status}` };
    }
    return mapIssue(res.json);
  }

  async lookupTransaction(transactionId: string, bookingId?: string | null): Promise<IssueResult | null> {
    const res = await httpRequest({
      provider: this.code,
      operation: 'transaction-lookup',
      method: 'GET',
      url: this.base() + BUDDHA_AIR_PATHS.lookup(transactionId),
      timeoutMs: this.cfg.BUDDHA_AIR_TIMEOUT_MS,
      bookingId,
      retries: 1,
    });
    if (res.status === 404) return null;
    if (res.status >= 400) throw new AppError('PROVIDER_UNAVAILABLE', `Buddha Air lookup failed (${res.status})`);
    const json = res.json;
    // Buddha Air answers an unknown transaction with 200 and `payload: []`.
    const payload = json && typeof json === 'object' && 'payload' in json ? (json as { payload: unknown }).payload : json;
    if (payload === null || payload === undefined || (Array.isArray(payload) && payload.length === 0)) return null;
    const result = mapIssue(json);
    // A lookup that says "not found" is not a failure of ticketing.
    if (result.outcome === 'FAILED' && /not\s*found|no\s*record|does not exist/i.test(result.message ?? '')) return null;
    return result;
  }

  async getFlightStatus(from: string, to: string): Promise<FlightStatusItem[]> {
    const res = await httpRequest({
      provider: this.code,
      operation: 'flight-status',
      method: 'GET',
      url: this.base() + BUDDHA_AIR_PATHS.status(from, to),
      timeoutMs: this.cfg.BUDDHA_AIR_TIMEOUT_MS,
      retries: 1,
    });
    if (res.status >= 400) throw new AppError('PROVIDER_UNAVAILABLE', `Flight status unavailable (${res.status})`);
    this.rejectIfError(res.json, 'flight-status');
    return mapFlightStatus(res.json);
  }

  async downloadInvoice(pnr: string, bookingId?: string | null): Promise<InvoiceDocument> {
    const res = await httpRequest({
      provider: this.code,
      operation: 'download-invoice',
      method: 'GET',
      url: this.base() + BUDDHA_AIR_PATHS.invoice(pnr),
      timeoutMs: this.cfg.BUDDHA_AIR_TIMEOUT_MS,
      bookingId,
      binary: true,
      retries: 1,
    });
    if (res.status >= 400) throw new AppError('PROVIDER_UNAVAILABLE', `Invoice unavailable (${res.status})`);
    const filename = `buddha-air-invoice-${pnr}.pdf`;
    if (res.buffer) return { contentType: res.contentType || 'application/pdf', data: res.buffer, filename };
    this.rejectIfError(res.json, 'download-invoice');
    const ref = extractInvoiceRef(res.json);
    if (ref.base64) return { contentType: 'application/pdf', data: Buffer.from(ref.base64, 'base64'), filename };
    if (ref.url) {
      const file = await httpRequest({
        provider: this.code,
        operation: 'download-invoice-file',
        method: 'GET',
        url: ref.url,
        timeoutMs: this.cfg.BUDDHA_AIR_TIMEOUT_MS,
        bookingId,
        binary: true,
      });
      if (file.buffer) return { contentType: file.contentType || 'application/pdf', data: file.buffer, filename };
    }
    throw new AppError('PROVIDER_INVALID_RESPONSE', 'Buddha Air invoice response could not be read');
  }
}
