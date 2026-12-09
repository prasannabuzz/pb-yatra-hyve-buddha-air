/**
 * The ONLY module that interprets Buddha Air response JSON.
 *
 * The V2 documentation defines no response schemas (see docs/buddha-air-api-analysis.md §4).
 * This mapper therefore:
 *   - accepts a list of plausible key aliases for each field,
 *   - requires the fields needed to sell and price a seat safely,
 *   - DROPS any item it cannot map (counted, logged) instead of inventing values.
 * Verified against the Buddha Air UAT sandbox on 2026-12-09: every response is wrapped as
 * `{ payload, message, success, code }`; search items carry `sector_pair`, `flight_time` (departure),
 * and fares in `air_fare[0]` with `child_`-prefixed child fields; reserve returns `ttl` as a zone-less
 * Nepal-time timestamp; issue/lookup return one row per passenger with `ticket_no` and `name`.
 */
import type {
  FlightOffer,
  FlightStatusItem,
  IssueResult,
  IssuedTicket,
  ProviderFare,
  ReserveResult,
  SearchQuery,
  Sector,
} from '../types';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

const norm = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Case/underscore-insensitive key lookup. */
export function pick(o: Obj, aliases: string[]): unknown {
  const wanted = new Set(aliases.map(norm));
  for (const [k, v] of Object.entries(o)) if (wanted.has(norm(k)) && v !== undefined && v !== null && v !== '') return v;
  return undefined;
}
const has = (o: Obj, aliases: string[]) => pick(o, aliases) !== undefined;

const str = (v: unknown): string | null => (v === undefined || v === null || v === '' ? null : String(v).trim());
export const num = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v.replace(/,/g, '')))) return Number(v.replace(/,/g, ''));
  return null;
};
const bool = (v: unknown): boolean | null => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') {
    const s = v.toLowerCase();
    if (['y', 'yes', 'true', '1', 'refundable'].includes(s)) return true;
    if (['n', 'no', 'false', '0', 'non-refundable', 'nonrefundable'].includes(s)) return false;
  }
  if (typeof v === 'number') return v !== 0;
  return null;
};

const K = {
  offerId: ['flight_search_id', 'flightSearchId', 'search_id'],
  flightNo: ['flight_no', 'flight_number', 'flightNo', 'flight_code', 'flight'],
  from: ['sector_from', 'from', 'origin', 'departure_sector', 'from_sector', 'departure_airport'],
  to: ['sector_to', 'to', 'destination', 'arrival_sector', 'to_sector', 'arrival_airport'],
  date: ['flight_date', 'departure_date', 'date', 'travel_date'],
  depTime: ['departure_time', 'dep_time', 'departure_at', 'flight_time', 'std'],
  arrTime: ['arrival_time', 'arr_time', 'arrival_at', 'sta'],
  duration: ['duration', 'duration_minutes', 'flight_duration'],
  aircraft: ['aircraft_type', 'aircraft', 'aircraft_model'],
  fareClass: ['class_code', 'fare_class', 'class', 'rbd', 'booking_class'],
  fareType: ['fare_type', 'faretype', 'fare_basis'],
  seats: ['available_seats', 'seats_available', 'seat_available', 'no_of_seats', 'seats', 'availability'],
  refundable: ['refundable', 'is_refundable', 'refundable_status', 'refund'],
  baggage: ['free_baggage', 'baggage', 'baggage_allowance'],
  currency: ['currency', 'currency_code'],
  fareCharge: ['fare_charge', 'farecharge', 'base_fare', 'fare'],
  surcharge: ['surcharge', 'fuel_surcharge', 'fsc'],
  airlineNet: ['net_fare'],
  airlineCommission: ['commission_amt', 'commission_amty'],
  vat: ['vat'],
  gst: ['gst'],
  psc: ['psc', 'passenger_service_charge', 'service_charge'],
  taxType: ['tax_type', 'tax_regime'],
  paxType: ['pax_type', 'passenger_type', 'type'],
  conditions: ['fare_rules', 'fare_conditions', 'conditions', 'rules', 'cancellation_policy'],
  pnr: ['pnr', 'pnr_no', 'pnr_number', 'record_locator'],
  ticketNo: ['ticket_no', 'ticket_number', 'eticket_no', 'e_ticket_no', 'ticketno'],
  firstName: ['first_name', 'firstname'],
  lastName: ['last_name', 'lastname', 'surname'],
  status: ['status', 'ticket_status', 'booking_status', 'state'],
  message: ['message', 'msg', 'error', 'error_message', 'detail', 'remarks'],
  expiry: ['hold_expiry', 'expires_at', 'expiry', 'expiry_time', 'time_limit', 'hold_till', 'ttl'],
  reference: ['reservation_id', 'reserve_id', 'booking_id', 'reference', 'reservation_ref'],
};

// ---------------------------------------------------------------- envelope

/** Detects an explicit error envelope. Returns message or null. */
export function explicitError(json: unknown): string | null {
  if (!isObj(json)) return null;
  const status = pick(json, ['status', 'success', 'is_success', 'result']);
  const failed =
    status === false ||
    (typeof status === 'string' && ['error', 'failed', 'failure', 'fail', 'false'].includes(status.toLowerCase())) ||
    (isObj(json.error) || (typeof json.error === 'string' && json.error !== '')) ||
    (Array.isArray(json.errors) && json.errors.length > 0);
  if (!failed) return null;
  const m = pick(json, K.message);
  if (typeof m === 'string') return m;
  if (isObj(m)) return str(pick(m, K.message)) ?? JSON.stringify(m).slice(0, 200);
  if (Array.isArray(json.errors)) return json.errors.map((e) => (isObj(e) ? str(pick(e, K.message)) : str(e))).join('; ');
  return 'The airline reported an error';
}

/** Walks the JSON and returns arrays whose elements look like flight offers, with the key path. */
function collectOfferItems(json: unknown, path: string[] = [], out: { path: string[]; item: Obj }[] = [], depth = 0) {
  if (depth > 8) return out;
  if (Array.isArray(json)) {
    for (const el of json) {
      if (isObj(el) && has(el, K.offerId)) out.push({ path, item: el });
      else collectOfferItems(el, path, out, depth + 1);
    }
  } else if (isObj(json)) {
    for (const [k, v] of Object.entries(json)) collectOfferItems(v, [...path, k], out, depth + 1);
  }
  return out;
}

// ---------------------------------------------------------------- time helpers

export function toHHmm(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const m = s.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?/i);
  if (!m) {
    const compact = s.match(/^(\d{2})(\d{2})$/);
    return compact ? `${compact[1]}:${compact[2]}` : null;
  }
  let h = Number(m[1]);
  const ap = m[3]?.toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  if (h > 23) return null;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

function toDate(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

function durationFrom(dep: string | null, arr: string | null, raw: unknown): number | null {
  const n = num(raw);
  if (n !== null && n > 0 && n < 24 * 60) return Math.round(n);
  const s = str(raw);
  if (s) {
    const hm = s.match(/(\d+)\s*h(?:\w*)?\s*(\d+)?/i) ?? s.match(/^(\d{1,2}):(\d{2})$/);
    if (hm) return Number(hm[1]) * 60 + Number(hm[2] ?? 0);
  }
  if (dep && arr) {
    const [dh, dm] = dep.split(':').map(Number);
    const [ah, am] = arr.split(':').map(Number);
    let d = ah * 60 + am - (dh * 60 + dm);
    if (d < 0) d += 24 * 60;
    return d > 0 ? d : null;
  }
  return null;
}

// ---------------------------------------------------------------- fares

/** Buddha Air sends sector names in capitals ("KATHMANDU"); show them as "Kathmandu". Mixed-case input is left alone. */
export function titleCase(s: string): string {
  return s === s.toUpperCase() && /[A-Z]/.test(s) && s.length > 3 ? s.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_, a, b) => a + b.toUpperCase()) : s;
}

/** `25` (kg, as Buddha Air sends it) → "25 kg"; free text is kept as is. */
function baggageText(v: unknown): string | null {
  const n = num(v);
  if (n !== null) return `${n} kg`;
  return str(v);
}

const FARE_KEYS = [...K.fareCharge, ...K.surcharge, ...K.psc];

function fareFromObject(o: Obj, paxType: 'ADULT' | 'CHILD'): ProviderFare | null {
  // All three components must be explicitly present — a missing PSC or surcharge would under-price the seat.
  const fareCharge = num(pick(o, K.fareCharge));
  const surchargeRaw = pick(o, K.surcharge);
  const pscRaw = pick(o, K.psc);
  if (fareCharge === null || surchargeRaw === undefined || pscRaw === undefined) return null;
  const surcharge = num(surchargeRaw);
  const psc = num(pscRaw);
  if (surcharge === null || psc === null || fareCharge < 0 || surcharge < 0 || psc < 0) return null;
  let tax = str(pick(o, K.taxType))?.toUpperCase() ?? null;
  if (tax !== 'VAT' && tax !== 'GST') {
    // Buddha Air states the regime implicitly: whichever of vat / gst is charged.
    if ((num(pick(o, K.gst)) ?? 0) > 0) tax = 'GST';
    else if ((num(pick(o, K.vat)) ?? 0) > 0) tax = 'VAT';
    else tax = null;
  }
  return {
    paxType,
    fareCharge,
    surcharge,
    psc,
    taxRegime: tax === 'VAT' || tax === 'GST' ? tax : null,
    airlineNetFare: num(pick(o, K.airlineNet)),
    airlineCommission: num(pick(o, K.airlineCommission)),
  };
}

/** The flat per-passenger fare object: `air_fare[0]` for Buddha Air, else the item itself. */
function airFareObject(item: Obj): Obj {
  const air = pick(item, ['air_fare', 'airfare']);
  return Array.isArray(air) ? (air.find(isObj) ?? item) : isObj(air) ? air : item;
}

function extractFares(item: Obj, needChild: boolean): ProviderFare[] | null {
  const result: ProviderFare[] = [];
  // Shape A: fares: [{pax_type: 'ADULT', fare_charge, surcharge, psc}, …]
  const list = pick(item, ['fares', 'fare_details', 'fare_breakdown', 'pax_fares', 'fare_list']);
  if (Array.isArray(list)) {
    for (const f of list) {
      if (!isObj(f)) continue;
      const t = str(pick(f, K.paxType))?.toUpperCase();
      const paxType = t?.startsWith('ADT') || t?.startsWith('ADU') ? 'ADULT' : t?.startsWith('CH') ? 'CHILD' : null;
      if (!paxType) continue;
      const fare = fareFromObject(f, paxType);
      if (fare) result.push(fare);
    }
  }
  // Shape B: adult_fare: {…} / child_fare: {…}
  for (const [paxType, keys] of [
    ['ADULT', ['adult_fare', 'adult', 'adt', 'fare_adult']],
    ['CHILD', ['child_fare', 'child', 'chd', 'fare_child']],
  ] as const) {
    if (result.some((r) => r.paxType === paxType)) continue;
    const v = pick(item, keys as unknown as string[]);
    if (isObj(v)) {
      const fare = fareFromObject(v, paxType);
      if (fare) result.push(fare);
    }
  }
  // Shape C: flat fare_charge/surcharge/psc (adult); child_ prefixed variants for children.
  // Buddha Air nests this flat object as air_fare[0]; older shapes put it on the item itself.
  const flat = airFareObject(item);
  if (!result.some((r) => r.paxType === 'ADULT') && FARE_KEYS.some((k) => k in flat)) {
    const fare = fareFromObject(flat, 'ADULT');
    if (fare) result.push(fare);
  }
  if (!result.some((r) => r.paxType === 'CHILD')) {
    const childFlat: Obj = {};
    for (const [k, v] of Object.entries(flat)) if (/^child_/i.test(k)) childFlat[k.replace(/^child_/i, '')] = v;
    // Buddha Air has no child_psc: the passenger service charge is a single value for both pax types.
    if (Object.keys(childFlat).length && pick(childFlat, K.psc) === undefined) {
      const sharedPsc = pick(flat, K.psc);
      if (sharedPsc !== undefined) childFlat.psc = sharedPsc;
    }
    const fare = Object.keys(childFlat).length ? fareFromObject(childFlat, 'CHILD') : null;
    if (fare) result.push(fare);
  }
  if (!result.some((r) => r.paxType === 'ADULT')) return null;
  if (needChild && !result.some((r) => r.paxType === 'CHILD')) return null;
  return result;
}

// ---------------------------------------------------------------- public mappers

export function mapSectors(json: unknown): Sector[] {
  let list: unknown = json;
  if (isObj(json)) list = pick(json, ['payload', 'data', 'sectors', 'result', 'results', 'items']) ?? json;
  const out: Sector[] = [];
  const push = (code: unknown, name: unknown, city?: unknown, country?: unknown) => {
    const c = str(code)?.toUpperCase();
    if (!c || !/^[A-Z]{3,4}$/.test(c)) return;
    out.push({ code: c, name: titleCase(str(name) ?? c), city: str(city), country: str(country)?.toUpperCase().slice(0, 2) ?? null });
  };
  if (Array.isArray(list)) {
    for (const s of list) {
      if (typeof s === 'string') push(s, s);
      else if (isObj(s))
        push(
          pick(s, ['sector_code', 'code', 'sector', 'iata', 'airport_code']),
          pick(s, ['sector_name', 'name', 'airport_name', 'description', 'city']),
          pick(s, ['city', 'city_name']),
          pick(s, ['country', 'country_code']),
        );
    }
  } else if (isObj(list)) {
    for (const [k, v] of Object.entries(list)) if (typeof v === 'string') push(k, v);
  }
  const seen = new Set<string>();
  return out.filter((s) => (seen.has(s.code) ? false : (seen.add(s.code), true)));
}

export function mapSearch(
  json: unknown,
  q: SearchQuery,
  airline: { code: string; name: string; provider: string },
): { offers: FlightOffer[]; dropped: number; reasons: string[] } {
  const items = collectOfferItems(json);
  const offers: FlightOffer[] = [];
  const reasons: string[] = [];
  let dropped = 0;
  for (const { path, item } of items) {
    const reason = (r: string) => {
      dropped++;
      reasons.push(r);
    };
    const offerId = str(pick(item, K.offerId));
    const flightNumber = str(pick(item, K.flightNo));
    if (!offerId || !flightNumber) {
      reason('missing flight_search_id or flight number');
      continue;
    }
    const pair = str(pick(item, ['sector_pair']))?.toUpperCase().match(/^([A-Z]{3,4})\s*-\s*([A-Z]{3,4})$/);
    const origin = str(pick(item, K.from))?.toUpperCase() ?? pair?.[1] ?? null;
    const destination = str(pick(item, K.to))?.toUpperCase() ?? pair?.[2] ?? null;
    const pathHint = path.join('.').toLowerCase();
    let direction: 'OUTBOUND' | 'INBOUND';
    if (origin && destination) {
      if (origin === q.origin && destination === q.destination) direction = 'OUTBOUND';
      else if (origin === q.destination && destination === q.origin) direction = 'INBOUND';
      else {
        reason(`unexpected sector ${origin}-${destination}`);
        continue;
      }
    } else if (/(inbound|return|arrival_flights|ret)/.test(pathHint)) direction = 'INBOUND';
    else if (/(outbound|departure|onward|out)/.test(pathHint) || q.tripType === 'ONE_WAY') direction = 'OUTBOUND';
    else {
      reason('cannot determine direction');
      continue;
    }
    const expectedDate = direction === 'OUTBOUND' ? q.departureDate : (q.returnDate ?? null);
    const departureDate = toDate(pick(item, K.date)) ?? expectedDate;
    if (!departureDate) {
      reason('missing departure date');
      continue;
    }
    const fares = extractFares(item, q.children > 0);
    if (!fares) {
      reason('fare components (fare charge / surcharge / PSC) missing');
      continue;
    }
    const departureTime = toHHmm(pick(item, K.depTime));
    const arrivalTime = toHHmm(pick(item, K.arrTime));
    const seats = num(pick(item, K.seats));
    if (seats !== null && seats < q.adults + q.children) {
      // Airline says not enough seats — not an offer we can sell.
      continue;
    }
    const conditionsRaw = pick(item, K.conditions);
    const conditions = Array.isArray(conditionsRaw)
      ? conditionsRaw.map((c) => str(isObj(c) ? pick(c, ['text', 'description', 'rule']) : c)).filter((c): c is string => !!c)
      : str(conditionsRaw)
        ? [str(conditionsRaw)!]
        : [];
    const before24 = str(pick(item, ['cancellation_before_24']));
    const after24 = str(pick(item, ['cancellation_after_24']));
    if (before24) conditions.push(`Cancellation fee: ${before24} if cancelled more than 24 hours before departure.`);
    if (after24) conditions.push(`Cancellation fee: ${after24} if cancelled within 24 hours of departure.`);
    offers.push({
      provider: airline.provider,
      providerOfferId: offerId,
      airlineCode: airline.code,
      airlineName: airline.name,
      flightNumber: flightNumber.toUpperCase(),
      origin: origin ?? (direction === 'OUTBOUND' ? q.origin : q.destination),
      destination: destination ?? (direction === 'OUTBOUND' ? q.destination : q.origin),
      departureDate,
      departureTime,
      arrivalTime,
      durationMinutes: durationFrom(departureTime, arrivalTime, pick(item, K.duration)),
      aircraft: str(pick(item, K.aircraft)),
      fareClass: str(pick(item, K.fareClass)),
      fareType: str(pick(item, K.fareType)),
      seatsAvailable: seats,
      refundable: bool(pick(item, K.refundable)),
      baggage: baggageText(pick(item, K.baggage)),
      currency: (str(pick(item, K.currency)) ?? str(pick(airFareObject(item), K.currency)))?.toUpperCase() ?? 'NPR',
      direction,
      fares,
      conditions,
    });
  }
  return { offers, dropped, reasons };
}

function parseExpiry(v: unknown, now: Date): Date | null {
  const n = num(v);
  if (n !== null) {
    if (n > 1e12) return new Date(n); // epoch ms
    if (n > 1e9) return new Date(n * 1000); // epoch s
    if (n > 0 && n < 24 * 60) return new Date(now.getTime() + n * 60_000); // minutes
    return null;
  }
  const s = str(v);
  if (!s) return null;
  // Buddha Air sends zone-less timestamps (e.g. 2026-12-09T10:49:32.554038) in Nepal time.
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/i.test(s);
  const d = new Date(hasZone ? s : s.replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1') + '+05:45');
  return Number.isNaN(d.getTime()) ? null : d;
}

function findDeep(json: unknown, aliases: string[], depth = 0): unknown {
  if (depth > 6) return undefined;
  if (isObj(json)) {
    const direct = pick(json, aliases);
    if (direct !== undefined && !isObj(direct) && !Array.isArray(direct)) return direct;
    for (const v of Object.values(json)) {
      const f = findDeep(v, aliases, depth + 1);
      if (f !== undefined) return f;
    }
  } else if (Array.isArray(json)) {
    for (const v of json) {
      const f = findDeep(v, aliases, depth + 1);
      if (f !== undefined) return f;
    }
  }
  return undefined;
}

export function mapReserve(json: unknown, now = new Date()): ReserveResult {
  return {
    providerReference: str(findDeep(json, K.reference)),
    pnr: str(findDeep(json, K.pnr))?.toUpperCase() ?? null,
    holdExpiresAt: parseExpiry(findDeep(json, K.expiry), now),
  };
}

function collectTickets(json: unknown, out: IssuedTicket[] = [], depth = 0): IssuedTicket[] {
  if (depth > 8) return out;
  if (Array.isArray(json)) json.forEach((v) => collectTickets(v, out, depth + 1));
  else if (isObj(json)) {
    const t = str(pick(json, K.ticketNo));
    if (t) {
      let firstName = str(pick(json, K.firstName));
      let lastName = str(pick(json, K.lastName));
      const full = str(pick(json, ['name', 'passenger_name']));
      if (!firstName && !lastName && full) {
        const parts = full.split(/\s+/);
        lastName = parts.length > 1 ? parts.pop()! : null;
        firstName = parts.join(' ');
      }
      out.push({
        ticketNumber: t,
        firstName,
        lastName,
        flightNumber: str(pick(json, K.flightNo)),
      });
    }
    for (const v of Object.values(json)) if (typeof v === 'object') collectTickets(v, out, depth + 1);
  }
  return out;
}

const SUCCESS_WORDS = ['success', 'successful', 'issued', 'ticketed', 'confirmed', 'completed', 'ok'];
const FAILURE_WORDS = ['failed', 'failure', 'error', 'rejected', 'cancelled', 'canceled', 'void', 'expired'];

/**
 * Interprets an issue_ticket / lookup response.
 * ISSUED requires a PNR AND at least one ticket number. Buddha Air wraps every response in `success: true`
 * (even a reserve), so neither a PNR nor the success flag proves a ticket exists — `ticket_no` does.
 */
export function mapIssue(json: unknown): IssueResult {
  const err = explicitError(json);
  const message = err ?? str(findDeep(json, K.message));
  const pnr = str(findDeep(json, K.pnr))?.toUpperCase() ?? null;
  const tickets = collectTickets(json);
  const statusRaw = isObj(json) ? pick(json, K.status) ?? pick(json, ['success']) : undefined;
  const statusInner = statusRaw === undefined ? findDeep(json, ['ticket_status', 'booking_status']) : statusRaw;
  const s = typeof statusInner === 'string' ? statusInner.toLowerCase() : statusInner;
  const explicitSuccess = s === true || (typeof s === 'string' && SUCCESS_WORDS.includes(s));
  const explicitFailure = err !== null || s === false || (typeof s === 'string' && FAILURE_WORDS.includes(s));

  if (explicitFailure) return { outcome: 'FAILED', pnr, tickets: [], message: message ?? 'Ticket issuance failed' };
  if (pnr && tickets.length > 0 && !explicitFailure) return { outcome: 'ISSUED', pnr, tickets, message };
  return { outcome: 'PENDING', pnr, tickets, message };
}

export function mapFlightStatus(json: unknown): FlightStatusItem[] {
  let list: unknown = json;
  if (isObj(json)) list = pick(json, ['payload', 'data', 'flights', 'result', 'results', 'items', 'flight_status']) ?? [json];
  if (!Array.isArray(list)) return [];
  return list.filter(isObj).map((f) => ({
    flightNumber: str(pick(f, K.flightNo)),
    status: str(pick(f, ['flight_status', 'status', 'state'])),
    scheduledDeparture: toHHmm(pick(f, ['scheduled_departure', 'std', 'departure_time', 'scheduled_time', 'flight_time'])),
    estimatedDeparture: toHHmm(pick(f, ['estimated_departure', 'etd', 'expected_departure', 'revised_time'])),
    remarks: str(pick(f, ['flight_remarks', 'remarks', 'remark', 'note', 'message'])),
  }));
}

export function extractInvoiceRef(json: unknown): { url: string | null; base64: string | null } {
  const url = str(findDeep(json, ['url', 'invoice_url', 'download_url', 'link']));
  const b64 = str(findDeep(json, ['base64', 'file', 'invoice', 'pdf', 'content']));
  return { url: url && /^https?:\/\//.test(url) ? url : null, base64: b64 && b64.length > 100 ? b64 : null };
}
