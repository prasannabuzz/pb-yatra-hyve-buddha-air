/**
 * TEST DOUBLE for the Buddha Air V2 API — used by automated tests and optional local UI development.
 *
 * Paths match ReservationApisV2.json exactly. Response BODIES are an assumed shape (the vendor docs
 * define none) chosen to exercise the mapper; they are NOT real airline data and must never be
 * presented as such. The API refuses BUDDHA_AIR_ENV=stub in production.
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
  sectors: { sector_code: string; sector_name: string }[];
  /** Generates flights for a given route & date. */
  flights: (from: string, to: string, date: string) => StubFlight[];
  searchIds: Map<string, StubFlight>;
  reserved: Set<string>;
  issued: Map<string, { pnr: string; tickets: { first_name: string; last_name: string; ticket_no: string }[] }>;
  behaviour: {
    searchDelayMs: number;
    reserveFails: boolean;
    issueMode: 'ok' | 'fail' | 'timeout' | 'garbage' | 'pnr_only';
    /** After an issue timeout, lookup reports the ticket as issued. */
    lookupAfterTimeout: 'issued' | 'not_found';
    fareBump: number; // added to fare_charge on subsequent searches
    requireSignature: boolean;
  };
  calls: { method: string; path: string; body: unknown; headers: http.IncomingHttpHeaders }[];
  searchCount: number;
}

const DEFAULT_SECTORS = [
  { sector_code: 'KTM', sector_name: 'Kathmandu' },
  { sector_code: 'PKR', sector_name: 'Pokhara' },
  { sector_code: 'BDP', sector_name: 'Bhadrapur' },
  { sector_code: 'BWA', sector_name: 'Bhairahawa' },
  { sector_code: 'KEP', sector_name: 'Nepalgunj' },
  { sector_code: 'BIR', sector_name: 'Biratnagar' },
  { sector_code: 'BHR', sector_name: 'Bharatpur' },
  { sector_code: 'JKR', sector_name: 'Janakpur' },
  { sector_code: 'TMI', sector_name: 'Tumlingtar' },
  { sector_code: 'DHI', sector_name: 'Dhangadhi' },
];

export function defaultFlights(from: string, to: string, date: string): StubFlight[] {
  return [
    { no: 'U4 601', dep: '07:00', arr: '07:25', seats: 12, fare: 4000 },
    { no: 'U4 605', dep: '11:30', arr: '11:55', seats: 3, fare: 4500 },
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
    behaviour: { searchDelayMs: 0, reserveFails: false, issueMode: 'ok', lookupAfterTimeout: 'issued', fareBump: 0, requireSignature: false },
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
    const P = '/api/v1/json/external';

    if (req.method === 'GET' && path === `${P}/sectors`) return send(200, { status: true, data: state.sectors });

    if (req.method === 'POST' && path === `${P}/flight-search`) {
      if (state.behaviour.requireSignature && !req.headers['x-signature']) return send(401, { status: false, message: 'Invalid signature' });
      if (body?.username !== 'stub-user' || body?.password !== 'stub-pass') return send(401, { status: false, message: 'Invalid credentials' });
      if (state.behaviour.searchDelayMs) await new Promise((r) => setTimeout(r, state.behaviour.searchDelayMs));
      const bump = state.searchCount++ > 0 ? state.behaviour.fareBump : 0;
      const mk = (from: string, to: string, date: string) =>
        state.flights(from, to, date).map((f) => {
          const id = randomUUID();
          const g = { ...f, adult: { ...f.adult, fare_charge: f.adult.fare_charge + bump } };
          state.searchIds.set(id, g);
          return { flight_search_id: id, ...g };
        });
      const outbound = mk(body.sector_from, body.sector_to, body.departure_date);
      const inbound = body.trip_type === 'R' ? mk(body.sector_to, body.sector_from, body.return_date) : [];
      return send(200, { status: true, data: { outbound, inbound } });
    }

    if (req.method === 'POST' && path === `${P}/flight-reserve`) {
      if (state.behaviour.reserveFails) return send(200, { status: false, message: 'Seat not available' });
      const ids: string[] = body?.flight_search_id ?? [];
      if (!ids.length || ids.some((id) => !state.searchIds.has(id))) return send(200, { status: false, message: 'Invalid flight_search_id' });
      ids.forEach((id) => state.reserved.add(id));
      return send(200, { status: true, data: { reservation_id: randomUUID(), hold_expiry: new Date(Date.now() + 15 * 60_000).toISOString() } });
    }

    if (req.method === 'POST' && path === `${P}/issue_ticket`) {
      const ids: string[] = body?.flight_search_id ?? [];
      if (ids.some((id) => !state.reserved.has(id))) return send(200, { status: false, message: 'Reservation not found' });
      const mode = state.behaviour.issueMode;
      if (mode === 'fail') return send(200, { status: false, message: 'Insufficient agency balance' });
      if (mode === 'garbage') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        return res.end('<html>gateway error</html>');
      }
      const pnr = pnrGen();
      const tickets = (body.passengers as any[]).flatMap((p) =>
        ids.map(() => ({ first_name: p.first_name, last_name: p.last_name, ticket_no: `1234${Math.floor(Math.random() * 1e9)}` })),
      );
      if (mode === 'timeout') {
        if (state.behaviour.lookupAfterTimeout === 'issued') state.issued.set(body.transaction_id, { pnr, tickets });
        return; // never respond → client timeout
      }
      if (mode === 'pnr_only') return send(200, { data: { pnr } });
      state.issued.set(body.transaction_id, { pnr, tickets });
      return send(200, { status: true, message: 'Ticket issued', data: { pnr, passengers: tickets } });
    }

    const lookup = path.match(new RegExp(`^${P}/lookup/transaction/(.+)$`));
    if (req.method === 'GET' && lookup) {
      const t = state.issued.get(decodeURIComponent(lookup[1]));
      if (!t) return send(404, { status: false, message: 'Transaction not found' });
      return send(200, { status: true, data: { pnr: t.pnr, ticket_status: 'ISSUED', passengers: t.tickets } });
    }

    const st = path.match(new RegExp(`^${P}/flight-status/sector-pair/([A-Z]+)/([A-Z]+)$`));
    if (req.method === 'GET' && st) {
      return send(200, { status: true, data: [{ flight_no: 'U4 601', flight_status: 'ON TIME', departure_time: '07:00', remarks: null }] });
    }

    const inv = path.match(new RegExp(`^${P}/download-invoice/pnr/(.+)$`));
    if (req.method === 'GET' && inv) {
      res.writeHead(200, { 'Content-Type': 'application/pdf' });
      return res.end(Buffer.from('%PDF-1.4\n% stub invoice\n%%EOF'));
    }
    send(404, { status: false, message: 'Not found' });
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
