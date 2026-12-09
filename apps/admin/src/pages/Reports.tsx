import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Ban, CircleDollarSign, Download, Plane, Receipt, Users } from 'lucide-react';
import { npr, nprCompact, get } from '../api';
import { AreaChart, BarChart, Donut, HBarList, SERIES } from '../components/charts';
import { Btn, DataTable, ErrorNote, Loading, PageHeader, Panel, StatCard, Tabs } from '../ui';
import { Gateway } from './Payments';

interface Report {
  days: number;
  totals: { bookings: number; prevBookings: number; revenue: number; prevRevenue: number; pax: number; avgFare: number; usd?: { bookings: number; revenue: number } };
  daily: { day: string; bookings: number; revenue: number; cancellations: number }[];
  routes: { route: string; bookings: number; revenue: number; pax: number; ticketed: number; avgFare: number }[];
  payments: { gateway: string; attempts: number; success: number; amount: number; failed: number }[];
  cancellations: { requested: number; approved: number; rejected: number; refunds: number; refundAmount: number; reasons: { reason: string; count: number }[] };
  airlines: { airline: string; code: string; bookings: number; revenue: number; ticketingSuccessRate: number | null; holdSuccessRate: number | null; avgIssueSeconds: number | null; apiSuccessRate: number | null }[];
}

type Tab = 'bookings' | 'revenue' | 'routes' | 'payments' | 'cancellations' | 'airlines';
const short = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const delta = (a: number, b: number) => (b ? ((a - b) / b) * 100 : null);
const pctf = (n: number | null) => (n == null ? '—' : `${(n * 100).toFixed(1)}%`);

function downloadCsv(name: string, head: string[], rows: (string | number)[][]) {
  const blob = new Blob([[head.join(','), ...rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))].join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const days = Number(params.get('days') ?? 30);
  const tab = (params.get('tab') ?? 'bookings') as Tab;
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState<{ status?: number; message: string } | null>(null);

  useEffect(() => {
    setR(null);
    get<Report>(`/reports?days=${days}`).then(setR).catch((e) => setErr({ status: e.status, message: e.message }));
  }, [days]);

  const set = (k: string, v: string) => setParams({ ...Object.fromEntries(params), [k]: v });

  const exportTab = () => {
    if (!r) return;
    if (tab === 'routes') downloadCsv(`routes-${days}d.csv`, ['route', 'bookings', 'pax', 'ticketed', 'revenue'], r.routes.map((x) => [x.route, x.bookings, x.pax, x.ticketed, x.revenue]));
    else if (tab === 'payments') downloadCsv(`payments-${days}d.csv`, ['gateway', 'attempts', 'success', 'failed', 'amount'], r.payments.map((x) => [x.gateway, x.attempts, x.success, x.failed, x.amount]));
    else downloadCsv(`daily-${days}d.csv`, ['day', 'bookings', 'revenue', 'cancellations'], r.daily.map((x) => [x.day, x.bookings, x.revenue, x.cancellations]));
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Reports & analytics"
        subtitle="Bookings, revenue, routes, payments, cancellations and airline performance."
        actions={
          <>
            <div className="flex rounded-lg bg-white p-0.5 ring-1 ring-line-strong" role="radiogroup" aria-label="Date range">
              {[7, 30, 90].map((n) => (
                <button key={n} role="radio" aria-checked={days === n} onClick={() => set('days', String(n))} className={`rounded-md px-3 py-1.5 text-xs font-bold ${days === n ? 'bg-brand-700 text-white' : 'text-ink-soft hover:text-ink'}`}>
                  {n} days
                </button>
              ))}
            </div>
            <Btn variant="secondary" onClick={exportTab} disabled={!r}>
              <Download className="h-4 w-4" /> CSV
            </Btn>
          </>
        }
      />
      {err && <ErrorNote msg={err.message} />}
      {!r ? (
        <Loading rows={8} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label={`Bookings · ${days}d`} value={r.totals.bookings.toLocaleString()} icon={<Plane className="h-4 w-4" />} delta={delta(r.totals.bookings, r.totals.prevBookings)} hint="vs previous period" />
            <StatCard label={`Revenue · ${days}d`} value={nprCompact(r.totals.revenue)} icon={<CircleDollarSign className="h-4 w-4" />} delta={delta(r.totals.revenue, r.totals.prevRevenue)} hint="vs previous period" />
            <StatCard label="Passengers" value={r.totals.pax.toLocaleString()} icon={<Users className="h-4 w-4" />} tone="info" />
            <StatCard label="Average booking value" value={npr(r.totals.avgFare)} icon={<Receipt className="h-4 w-4" />} tone="neutral" hint={r.totals.usd?.bookings ? `NPR bookings · plus ${r.totals.usd.bookings} foreign-national booking(s), ${npr(r.totals.usd.revenue, 'USD')}` : 'NPR bookings'} />
          </div>

          <Tabs
            value={tab}
            onChange={(v) => set('tab', v)}
            tabs={[
              { value: 'bookings', label: 'Bookings' },
              { value: 'revenue', label: 'Revenue' },
              { value: 'routes', label: 'Route performance' },
              { value: 'payments', label: 'Payments' },
              { value: 'cancellations', label: 'Cancellations' },
              { value: 'airlines', label: 'Airline performance' },
            ]}
          />

          {tab === 'bookings' && (
            <Panel title="Bookings per day" subtitle={`Last ${days} days`}>
              <AreaChart data={r.daily.map((x) => ({ label: short(x.day), value: x.bookings }))} ariaLabel="Bookings per day" format={(v) => Math.round(v).toString()} height={260} />
            </Panel>
          )}
          {tab === 'revenue' && (
            <Panel title="Verified revenue per day" subtitle="Payments captured (NPR; USD reported separately)">
              <BarChart data={r.daily.map((x) => ({ label: short(x.day), value: x.revenue }))} ariaLabel="Revenue per day" format={(v) => nprCompact(v).replace('NPR ', '')} height={260} />
            </Panel>
          )}
          {tab === 'routes' && (
            <div className="grid gap-4 xl:grid-cols-[1fr_1.4fr]">
              <Panel title="Top routes by revenue">
                <HBarList rows={r.routes.slice(0, 8).map((x) => ({ key: x.route, label: x.route, value: x.revenue, sub: `${x.bookings} bkg` }))} format={(v) => nprCompact(v)} />
              </Panel>
              <Panel title="Route performance" flush>
                <DataTable
                  rows={r.routes}
                  rowKey={(x) => x.route}
                  initialSort={{ key: 'rev', dir: 'desc' }}
                  cardTitle={(x) => x.route}
                  columns={[
                    { key: 'route', label: 'Route', hideOnCard: true, sort: (x) => x.route, render: (x) => <b>{x.route}</b> },
                    { key: 'b', label: 'Bookings', className: 'text-right', sort: (x) => x.bookings, render: (x) => <span className="tabular">{x.bookings}</span> },
                    { key: 'p', label: 'Passengers', className: 'text-right', sort: (x) => x.pax, render: (x) => <span className="tabular">{x.pax}</span> },
                    { key: 'c', label: 'Conversion', className: 'text-right', sort: (x) => x.ticketed / Math.max(1, x.bookings), render: (x) => <span className="tabular">{Math.round((x.ticketed / Math.max(1, x.bookings)) * 100)}%</span> },
                    { key: 'rev', label: 'Revenue', className: 'text-right', sort: (x) => x.revenue, render: (x) => <span className="font-semibold tabular">{npr(x.revenue)}</span> },
                  ]}
                />
              </Panel>
            </div>
          )}
          {tab === 'payments' && (
            <div className="grid gap-4 xl:grid-cols-[1fr_1.4fr]">
              <Panel title="Revenue share by provider">
                <Donut ariaLabel="Revenue by payment provider" data={r.payments.map((p, i) => ({ label: p.gateway, value: Math.round(p.amount), color: SERIES[i % SERIES.length] }))} center={<span className="text-xs font-bold text-ink-soft">NPR</span>} />
              </Panel>
              <Panel title="Payment provider report" flush>
                <DataTable
                  rows={r.payments}
                  rowKey={(p) => p.gateway}
                  cardTitle={(p) => <Gateway code={p.gateway} />}
                  columns={[
                    { key: 'g', label: 'Provider', hideOnCard: true, render: (p) => <Gateway code={p.gateway} /> },
                    { key: 'a', label: 'Attempts', className: 'text-right', sort: (p) => p.attempts, render: (p) => <span className="tabular">{p.attempts}</span> },
                    { key: 's', label: 'Success rate', className: 'text-right', sort: (p) => p.success / Math.max(1, p.attempts), render: (p) => <span className="tabular">{pctf(p.success / Math.max(1, p.attempts))}</span> },
                    { key: 'f', label: 'Failed', className: 'text-right', sort: (p) => p.failed, render: (p) => <span className="tabular">{p.failed}</span> },
                    { key: 'amt', label: 'Collected', className: 'text-right', sort: (p) => p.amount, render: (p) => <span className="font-semibold tabular">{npr(p.amount)}</span> },
                  ]}
                />
              </Panel>
            </div>
          )}
          {tab === 'cancellations' && (
            <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
              <div className="grid grid-cols-2 gap-3">
                <StatCard label="Requests open" value={r.cancellations.requested} icon={<Ban className="h-4 w-4" />} tone="warning" />
                <StatCard label="Approved" value={r.cancellations.approved} tone="success" />
                <StatCard label="Refunds raised" value={r.cancellations.refunds} tone="info" />
                <StatCard label="Refund value" value={npr(r.cancellations.refundAmount)} tone="neutral" />
              </div>
              <Panel title="Cancellation reasons">
                <HBarList color={SERIES[1]} rows={r.cancellations.reasons.sort((a, b) => b.count - a.count).map((x) => ({ key: x.reason, label: x.reason, value: x.count }))} />
                {r.cancellations.reasons.length === 0 && <p className="text-sm text-ink-faint">No cancellations in this period.</p>}
              </Panel>
              <Panel title="Cancellations per day" className="xl:col-span-2">
                <BarChart data={r.daily.map((x) => ({ label: short(x.day), value: x.cancellations }))} ariaLabel="Cancellations per day" color={SERIES[1]} height={180} />
              </Panel>
            </div>
          )}
          {tab === 'airlines' && (
            <Panel title="Airline performance" flush>
              <DataTable
                rows={r.airlines}
                rowKey={(a) => a.code}
                cardTitle={(a) => a.airline}
                columns={[
                  { key: 'a', label: 'Airline', hideOnCard: true, render: (a) => <b>{a.airline} <span className="font-mono text-xs text-ink-faint">{a.code}</span></b> },
                  { key: 'b', label: 'Bookings', className: 'text-right', render: (a) => <span className="tabular">{a.bookings}</span> },
                  { key: 'r', label: 'Revenue', className: 'text-right', render: (a) => <span className="tabular">{npr(a.revenue)}</span> },
                  { key: 'h', label: 'Hold success', className: 'text-right', render: (a) => pctf(a.holdSuccessRate) },
                  { key: 't', label: 'Ticketing success', className: 'text-right', render: (a) => pctf(a.ticketingSuccessRate) },
                  { key: 'api', label: 'API success', className: 'text-right', render: (a) => pctf(a.apiSuccessRate) },
                  { key: 's', label: 'Avg issue time', className: 'text-right', render: (a) => (a.avgIssueSeconds == null ? '—' : `${a.avgIssueSeconds}s`) },
                ]}
              />
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
