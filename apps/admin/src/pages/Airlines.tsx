import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Activity, CheckCircle2, Clock, KeyRound, Plus, ServerCrash, XCircle, Zap } from 'lucide-react';
import { AirlineMonogram, StatusPill, cx } from '@eyatra/ui';
import { ago, dt, get } from '../api';
import { HBarList, SERIES, StackBar, STATUS_COLORS } from '../components/charts';
import { DataTable, ErrorNote, Loading, PageHeader, Panel, StatCard, Status, Tabs } from '../ui';
import { ApiLogsPage } from './Other';

interface Sys {
  nodeEnv: string;
  airlines: { code: string; name: string; configured: boolean; environment: string; capabilities: Record<string, boolean | string> }[];
}
interface Logs {
  total: number;
  logs: { id: string; provider: string; operation: string; outcome: string; responseStatus: number | null; durationMs: number | null; createdAt: string; errorMessage: string | null }[];
  summary24h: { provider: string; operation: string; outcome: string; count: number; avgMs: number }[];
}

const CAP_LABEL: Record<string, string> = {
  roundTrip: 'Round-trip search',
  infants: 'Infant passengers',
  holds: 'Seat holds (PNR)',
  fareRevalidation: 'Fare revalidation',
  cancellation: 'Online cancellation',
  refund: 'Online refund',
  invoiceDownload: 'Invoice download',
  flightStatus: 'Flight status',
  transactionLookup: 'Transaction lookup',
};

export function AirlinesPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'overview';
  const [sys, setSys] = useState<Sys | null>(null);
  const [logs, setLogs] = useState<Logs | null>(null);
  const [lastOk, setLastOk] = useState<string | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    get<Sys>('/system').then(setSys).catch((e) => setErr(e.message));
    get<Logs>('/api-logs?outcome=FAILED&pageSize=8').then(setLogs).catch((e) => setErr(e.message));
    get<Logs>('/api-logs?outcome=SUCCESS&pageSize=1').then((r) => setLastOk(r.logs[0]?.createdAt ?? null)).catch(() => setLastOk(null));
  }, []);

  return (
    <div>
      <PageHeader title="Airline integrations" subtitle="Connection health, capabilities and API error monitoring for each airline provider." />
      <div className="mb-4">
        <Tabs value={tab} onChange={(v) => setParams(v === 'overview' ? {} : { tab: v })} tabs={[{ value: 'overview', label: 'Overview' }, { value: 'logs', label: 'API call log' }]} />
      </div>
      {tab === 'logs' ? (
        <ApiLogsPage />
      ) : (
        <>
          <ErrorNote msg={err} />
          {!sys || !logs ? (
            <Loading rows={6} />
          ) : (
            <div className="space-y-4">
              {sys.airlines.map((a) => {
                const mine = logs.summary24h.filter((s) => s.provider === a.code);
                const calls = mine.reduce((s, x) => s + x.count, 0);
                const ok = mine.filter((x) => x.outcome === 'SUCCESS').reduce((s, x) => s + x.count, 0);
                const rate = calls ? ok / calls : null;
                const avg = calls ? Math.round(mine.reduce((s, x) => s + x.avgMs * x.count, 0) / calls) : null;
                const health = !a.configured ? 'NOT_CONFIGURED' : rate === null ? 'OPERATIONAL' : rate >= 0.97 ? 'OPERATIONAL' : rate >= 0.85 ? 'DEGRADED' : 'DOWN';
                const ops = [...new Set(mine.map((m) => m.operation))].map((op) => {
                  const rows = mine.filter((m) => m.operation === op);
                  const n = rows.reduce((s, r) => s + r.count, 0);
                  const good = rows.filter((r) => r.outcome === 'SUCCESS').reduce((s, r) => s + r.count, 0);
                  return { op, n, good, failed: n - good, avg: Math.round(rows.reduce((s, r) => s + r.avgMs * r.count, 0) / Math.max(1, n)) };
                });
                return (
                  <Panel key={a.code} flush>
                    <div className="flex flex-wrap items-center gap-4 border-b border-line p-5">
                      <AirlineMonogram code="U4" size="lg" />
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-2 text-lg font-extrabold text-ink">
                          {a.name} <span className="rounded-md bg-mist px-1.5 py-0.5 font-mono text-xs text-ink-soft">IATA U4</span>
                        </p>
                        <p className="text-sm text-ink-soft">
                          Reservation API V2 · provider <span className="font-mono">{a.code}</span> · environment <b className="capitalize">{a.environment}</b>
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <StatusPill status={a.configured ? 'OPERATIONAL' : 'NOT_CONFIGURED'} label={a.configured ? 'Integrated' : 'Not configured'} />
                        <StatusPill status={health} label={health === 'OPERATIONAL' ? 'API operational' : health === 'DEGRADED' ? 'API degraded' : health === 'DOWN' ? 'API down' : 'No credentials'} />
                      </div>
                    </div>
                    <div className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-4">
                      <StatCard label="API success rate · 24 h" value={rate === null ? '—' : `${(rate * 100).toFixed(1)}%`} icon={<Activity className="h-4 w-4" />} tone={rate !== null && rate < 0.97 ? 'warning' : 'success'} hint={`${calls.toLocaleString()} calls`} />
                      <StatCard label="Avg response" value={avg === null ? '—' : `${avg.toLocaleString()} ms`} icon={<Zap className="h-4 w-4" />} tone="info" />
                      <StatCard label="Errors · 24 h" value={(calls - ok).toLocaleString()} icon={<ServerCrash className="h-4 w-4" />} tone={calls - ok ? 'danger' : 'neutral'} to="/airlines?tab=logs" />
                      <StatCard label="Last successful sync" value={lastOk === undefined ? '…' : lastOk ? ago(lastOk) : 'Never'} icon={<Clock className="h-4 w-4" />} tone="brand" hint={lastOk ? dt(lastOk) : undefined} />
                    </div>
                    <div className="grid gap-4 border-t border-line p-5 xl:grid-cols-[1.2fr_1fr]">
                      <div>
                        <p className="mb-3 text-[11px] font-bold uppercase tracking-wider text-ink-faint">Operation health · last 24 h</p>
                        {ops.length === 0 ? (
                          <p className="text-sm text-ink-faint">No calls in the last 24 hours.</p>
                        ) : (
                          <ul className="space-y-3">
                            {ops.sort((x, y) => y.n - x.n).map((o) => (
                              <li key={o.op} className="grid grid-cols-[130px_1fr_auto] items-center gap-3 text-sm">
                                <span className="font-mono text-xs font-semibold text-ink">{o.op}</span>
                                <StackBar parts={[{ value: o.good, color: STATUS_COLORS.success, label: 'Success' }, { value: o.failed, color: STATUS_COLORS.danger, label: 'Failed' }]} />
                                <span className="w-36 text-right text-xs text-ink-soft">
                                  <b className="text-ink">{o.n}</b> calls · {o.failed ? <b className="text-rhodo-600">{o.failed} failed</b> : '0 failed'} · {o.avg} ms
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                        <p className="mt-2 flex gap-3 text-[11px] text-ink-faint">
                          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: STATUS_COLORS.success }} /> Success</span>
                          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: STATUS_COLORS.danger }} /> Failed</span>
                        </p>
                      </div>
                      <div>
                        <p className="mb-3 text-[11px] font-bold uppercase tracking-wider text-ink-faint">Capabilities</p>
                        <ul className="grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2">
                          {Object.entries(a.capabilities).map(([k, v]) => {
                            const on = v === true || (typeof v === 'string' && v !== 'none');
                            return (
                              <li key={k} className={cx('flex items-center gap-2', on ? 'text-ink' : 'text-ink-faint')}>
                                {on ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className="h-4 w-4 text-line-strong" />}
                                {CAP_LABEL[k] ?? k}
                                {typeof v === 'string' && <span className="text-xs text-ink-faint">({v})</span>}
                              </li>
                            );
                          })}
                        </ul>
                        <p className="mt-4 flex items-start gap-2 rounded-lg bg-cloud p-3 text-xs text-ink-soft ring-1 ring-line">
                          <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-ink-faint" /> API credentials are stored server-side in environment configuration and are never displayed or editable here.
                        </p>
                      </div>
                    </div>
                  </Panel>
                );
              })}

              <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
                <Panel title="API error monitoring" subtitle="Most recent failed calls (payloads masked)" flush actions={<button onClick={() => setParams({ tab: 'logs' })} className="text-xs font-bold text-brand-700">Full log →</button>}>
                  <DataTable
                    rows={logs.logs}
                    rowKey={(l) => l.id}
                    cardTitle={(l) => l.operation}
                    empty={<p className="py-10 text-center text-sm text-ink-faint">No failed calls. 🎉</p>}
                    columns={[
                      { key: 't', label: 'Time', render: (l) => <span className="text-ink-soft">{ago(l.createdAt)}</span> },
                      { key: 'op', label: 'Operation', hideOnCard: true, render: (l) => <span className="font-mono text-xs">{l.operation}</span> },
                      { key: 'o', label: 'Outcome', render: (l) => <Status s={l.outcome} /> },
                      { key: 'h', label: 'HTTP', render: (l) => l.responseStatus ?? '—' },
                      { key: 'e', label: 'Error', render: (l) => <span className="block max-w-xs truncate text-xs text-ink-soft" title={l.errorMessage ?? ''}>{l.errorMessage ?? '—'}</span> },
                    ]}
                  />
                </Panel>
                <Panel title="Error types · 24 h">
                  <HBarList
                    color={SERIES[3]}
                    rows={Object.entries(logs.summary24h.filter((s) => s.outcome !== 'SUCCESS').reduce<Record<string, number>>((m, s) => ((m[s.outcome] = (m[s.outcome] ?? 0) + s.count), m), {})).map(([k, v]) => ({ key: k, label: k.replace('_', ' ').toLowerCase(), value: v }))}
                  />
                  {logs.summary24h.every((s) => s.outcome === 'SUCCESS') && <p className="text-sm text-ink-faint">No errors in the last 24 hours.</p>}
                </Panel>
              </div>

              <div className="flex items-center gap-4 rounded-xl border border-dashed border-line-strong bg-white p-5">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-mist text-ink-faint">
                  <Plus className="h-5 w-5" />
                </span>
                <div>
                  <p className="font-bold text-ink">More airlines</p>
                  <p className="text-sm text-ink-soft">New carriers plug in as an airline provider on the API — they’ll appear here automatically with the same monitoring.</p>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
