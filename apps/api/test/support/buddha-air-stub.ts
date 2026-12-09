/**
 * TEST DOUBLE for the Buddha Air V2 API — used by automated tests and optional local UI development.
 *
 * Paths match ReservationApisV2.json exactly. Response BODIES mirror the wire format observed on the
 * real Buddha Air UAT sandbox on 2026-12-09 (`{ payload, message, success, code }`, `air_fare[]`,
 * per-passenger issue rows, …) but the DATA is invented — it is not real airline inventory and must
 * never be presented as such. Like the real sandbox, nationalities other than NP/IN are quoted in USD.
 * The API refuses BUDDHA_AIR_ENV=stub in production.
 */
import http from 'node:http';
import { randomUUID } from 'node:crypto';

export interface StubFlight {
  flight_no: string;
  sector_from: string;
  sector_to: string;
  flight_date: string;
  departure_time: string;
  arrival_time: string;
  class_code: string;
  available_seats: number;
  adult: { fare_charge: number; surcharge: number; psc: number };
  child: { fare_charge: number; surcharge: number; psc: number };
  refundable: string;
  free_baggage: string;
}

export interface StubState {
  sectors: { code: string; name: string }[];
  /** Generates flights for a given route & date. */
  flights: (from: string, to: string, date: string) => StubFlight[];
  searchIds: Map<string, StubFlight & { currency: string }>;
  reserved: Set<string>;
  issued: Map<string, { pnr: string; tickets: { name: string; ticket_no: string; flight_no: string; pax_type: string }[] }>;
  behaviour: {
    searchDelayMs: number;
    reserveFails: boolean;
    issueMode: 'ok' | 'fail' | 'timeout' | 'garbage' | 'pnr_only';
    /** After an issue timeout, lookup reports the ticket as issued. */
    lookupAfterTimeout: 'issued' | 'not_found';
    fareBump: number; // added to fare_charge on subsequent searches
    requireSignature: boolean;
    /** Real sandbox quirk: issuing a ticket on a USD fare currently fails inside Buddha Air's own code. */
    usdIssueFails: boolean;
  };
  calls: { method: string; path: string; body: unknown; headers: http.IncomingHttpHeaders }[];
  searchCount: number;
}

const DEFAULT_SECTORS = [
  { code: 'KTM', name: 'KATHMANDU' },
  { code: 'PKR', name: 'POKHARA' },
  { code: 'BDP', name: 'BHADRAPUR' },
  { code: 'BWA', name: 'BHAIRAHAWA' },
  { code: 'KEP', name: 'NEPALGUNJ' },
  { code: 'BIR', name: 'BIRATNAGAR' },
  { code: 'BHR', name: 'BHARATPUR' },
  { code: 'JKR', name: 'JANAKPUR' },
  { code: 'TMI', name: 'TUMLINGTAR' },
  { code: 'DHI', name: 'DHANGADHI' },
];

export function defaultFlights(from: string, to: string, date: string): StubFlight[] {
  return [
    { no: '601', dep: '07:00', arr: '07:25', seats: 12, fare: 4000 },
    { no: '605', dep: '11:30', arr: '11:55', seats: 3, fare: 4500 },
  ].map((f) => ({
    flight_no: f.no,
    sector_from: from,
    sector_to: to,
    flight_date: date,
    departure_time: f.dep,
    arrival_time: f.arr,
    class_code: 'Y',
    available_seats: f.seats,
    adult: { fare_charge: f.fare, surcharge: 2000, psc: 500 },
    child: { fare_charge: f.fare / 2, surcharge: 2000, psc: 500 },
    refundable: 'Y',
    free_baggage: '20 KG',
  }));
}

export function createStubState(): StubState {
  return {
    sectors: DEFAULT_SECTORS,
    flights: defaultFlights,
    searchIds: new Map(),
    reserved: new Set(),
    issued: new Map(),
    behaviour: { searchDelayMs: 0, reserveFails: false, issueMode: 'ok', lookupAfterTimeout: 'issued', fareBump: 0, requireSignature: false, usdIssueFails: false },
    calls: [],
    searchCount: 0,
  };
}

const pnrGen = () => Math.random().toString(36).slice(2, 8).toUpperCase();

export async function startBuddhaAirStub(state = createStubState(), port = 0): Promise<{ url: string; state: StubState; close: () => Promise<void> }> {
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString('utf8');
    let body: any = null;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      body = raw;
    }
    const path = (req.url ?? '').split('?')[0];
    state.calls.push({ method: req.method ?? '', path, body, headers: req.headers });
    const send = (status: number, json: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(json));
    };
    const ok = (payload: unknown, message = 'Success.') => send(200, { payload, code: 200, success: true, message });
    const fail = (message: string, code = 400) => send(code, { payload: null, code, success: false, message });
    const P = '/api/v1/json/external';
    const currencyFor = (nationality: string) => (nationality === 'NP' || nationality === 'IN' ? 'NPR' : 'USD');
    const nameOf = (p: { first_name: string; last_name: string }) => `${p.first_name} ${p.last_name}`;
    const rows = (t: { pnr: string; tickets: { name: string; ticket_no: string; flight_no: string; pax_type: string }[] }) =>
      t.tickets.map((x) => ({ pnr: t.pnr, title: 'Mr', name: x.name, gender: 'MALE', pax_type: x.pax_type, nationality: 'NP', flight_no: x.flight_no, ticket_no: x.ticket_no, currency: 'NPR' }));

    if (req.method === 'GET' && path === `${P}/sectors`) return ok(state.sectors);

    if (req.method === 'POST' && path === `${P}/flight-search`) {
      if (state.behaviour.requireSignature && !req.headers['x-signature']) return fail('Invalid signature', 401);
      if (body?.username !== 'stub-user' || body?.password !== 'stub-pass') return fail('Invalid username or password');
      if (!body?.agency_id) return send(422, { payload: [{ type: 'missing', loc: ['body', 'agency_id'], msg: 'Field required' }], message: 'Validation error', success: false, code: 422 });
      if (state.behaviour.searchDelayMs) await new Promise((r) => setTimeout(r, state.behaviour.searchDelayMs));
      const bump = state.searchCount++ > 0 ? state.behaviour.fareBump : 0;
      const usd = currencyFor(body.nationality) === 'USD';
      const scale = usd ? 1 / 70 : 1; // USD fares are quoted on a different (not converted) tariff
      const r2 = (n: number) => Math.round(n * 100) / 100;
      const mk = (from: string, to: string, date: string) =>
        state.flights(from, to, date).map((f) => {
          const id = randomUUID();
          const g = { ...f, adult: { ...f.adult, fare_charge: f.adult.fare_charge + bump } };
          const currency = usd ? 'USD' : 'NPR';
          state.searchIds.set(id, { ...g, currency });
          const af = (x: { fare_charge: number; surcharge: number; psc: number }) => {
            const fc = r2(x.fare_charge * scale);
            const sc = r2(x.surcharge * scale);
            const psc = r2(x.psc * scale);
            const comm = r2((fc + sc) * 0.0475);
            const vat = r2((fc + sc - comm) * 0.13);
            return { fc, sc, psc, comm, vat, net: r2(fc + sc - comm + vat + psc) };
          };
          const a = af(g.adult);
          const c = af(g.child);
          return {
            flight_search_id: id,
            flight_date: g.flight_date,
            flight_no: g.flight_no,
            class_code: g.class_code,
            departure_city: g.sector_from,
            flight_time: `${g.departure_time}:00`,
            arrival_city: g.sector_to,
            arrival_time: `${g.arrival_time}:00`,
            sector_pair: `${g.sector_from}-${g.sector_to}`,
            air_fare: [
              {
                fare_charge: a.fc, surcharge: a.sc, child_fare_charge: c.fc, child_surcharge: c.sc, discount: 0, child_discount: 0, psc: a.psc,
                vat: a.vat, child_vat: c.vat, gst: 0, child_gst: 0, commission_amt: a.comm, child_commission_amt: c.comm,
                net_fare: a.net, child_net_fare: c.net, currency,
              },
            ],
            baggage: 25,
            refund: g.refundable === 'Y',
            cancellation_before_24: '10%',
            cancellation_after_24: '33%',
          };
        });
      const items = mk(body.sector_from, body.sector_to, body.departure_date);
      if (items.length === 0) return fail('No flights found');
      const inbound = body.trip_type === 'R' ? mk(body.sector_to, body.sector_from, body.return_date) : [];
      return ok({ outbound_flights: items, inbound_flights: inbound });
    }

    if (req.method === 'POST' && path === `${P}/flight-reserve`) {
      if (state.behaviour.reserveFails) return fail('No seat available for this flight');
      const ids: string[] = body?.flight_search_id ?? [];
      if (!ids.length || ids.some((id) => !state.searchIds.has(id))) return fail('No seat available for this flight');
      ids.forEach((id) => state.reserved.add(id));
      // Real ttl is a zone-less timestamp in Nepal time.
      const ttl = new Date(Date.now() + 15 * 60_000 + 5.75 * 3600_000).toISOString().replace('Z', '');
      return ok({ pnr: pnrGen(), no_of_pax: 1, ttl, flights: ids.map((id) => ({ flight_search_id: id })), booking_status: 'OK' });
    }

    if (req.method === 'POST' && path === `${P}/issue_ticket`) {
      const ids: string[] = body?.flight_search_id ?? [];
      if (ids.some((id) => !state.reserved.has(id))) return fail('Reservation not found');
      const mode = state.behaviour.issueMode;
      if (mode === 'fail') return fail('Insufficient agency balance');
      if (state.behaviour.usdIssueFails && ids.some((id) => state.searchIds.get(id)?.currency === 'USD')) {
        return fail("'>=' not supported between instances of 'datetime.date' and 'NoneType'");
      }
      if (mode === 'garbage') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        return res.end('<html>gateway error</html>');
      }
      const pnr = pnrGen();
      const tickets = (body.passengers as any[]).flatMap((p) =>
        ids.map((id) => ({ name: nameOf(p), pax_type: p.pax_type, flight_no: state.searchIds.get(id)?.flight_no ?? '', ticket_no: `1234${Math.floor(Math.random() * 1e9)}` })),
      );
      if (mode === 'timeout') {
        if (state.behaviour.lookupAfterTimeout === 'issued') state.issued.set(body.transaction_id, { pnr, tickets });
        return; // never respond → client timeout
      }
      if (mode === 'pnr_only') return ok({ pnr });
      state.issued.set(body.transaction_id, { pnr, tickets });
      return ok(rows({ pnr, tickets }));
    }

    const lookup = path.match(new RegExp(`^${P}/lookup/transaction/(.+)$`));
    if (req.method === 'GET' && lookup) {
      const t = state.issued.get(decodeURIComponent(lookup[1]));
      return ok(t ? rows(t) : [], 'success'); // unknown transaction → 200 with an empty payload
    }

    const st = path.match(new RegExp(`^${P}/flight-status/sector-pair/([A-Z]+)/([A-Z]+)$`));
    if (req.method === 'GET' && st) {
      return ok([{ flight_no: '601', departure: st[1], arrival: st[2], flight_time: '07:00', revised_time: '07:00', flight_status: null, flight_remarks: '' }]);
    }

    const inv = path.match(new RegExp(`^${P}/download-invoice/pnr/(.+)$`));
    if (req.method === 'GET' && inv) {
      res.writeHead(200, { 'Content-Type': 'application/pdf' });
      return res.end(Buffer.from('%PDF-1.4\n% stub invoice\n%%EOF'));
    }
    fail('Not found', 404);
  });
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', () => r()));
  const addr = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${addr.port}`,
    state,
    close: () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
