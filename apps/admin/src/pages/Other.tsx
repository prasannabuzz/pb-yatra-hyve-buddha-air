import { Fragment, useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAdmin } from '../context';
import { dt, get, npr, post, api } from '../api';
import { Btn, ErrorNote, Json, Panel, Status, Table } from '../ui';

export function PaymentsPage() {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<{ total: number; payments: { payment: any; reference: string }[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    get(`/payments?${params}`).then(setData).catch((e) => setErr(e.message));
  }, [params]);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold text-ink">Payments</h1>
      <div className="flex flex-wrap gap-2">
        {['', 'PENDING', 'SUCCESS', 'FAILED', 'CANCELLED', 'REFUNDED'].map((s) => (
          <Btn key={s} variant={(params.get('status') ?? '') === s ? 'primary' : 'secondary'} onClick={() => setParams(s ? { status: s } : {})}>
            {s || 'All'}
          </Btn>
        ))}
      </div>
      <ErrorNote msg={err} />
      <Panel title={data ? `${data.total} payment(s)` : 'Loading…'}>
        <Table head={['Booking', 'Gateway', 'Status', 'Amount', 'Verified', 'Merchant ref', 'Gateway ref', 'Created', 'Reason']} empty={data?.payments.length === 0}>
          {data?.payments.map(({ payment: p, reference }) => (
            <tr key={p.id}>
              <td className="px-3 py-2 font-bold">
                <Link to={`/bookings/${reference}`} className="text-brand-700">
                  {reference}
                </Link>
              </td>
              <td className="px-3 py-2">{p.gateway}</td>
              <td className="px-3 py-2">
                <Status s={p.status} />
              </td>
              <td className="px-3 py-2 tabular">{npr(p.amount, (p as { currency?: string }).currency)}</td>
              <td className="px-3 py-2 tabular">{npr(p.verifiedAmount, (p as { currency?: string }).currency)}</td>
              <td className="px-3 py-2 font-mono text-xs">{p.merchantReference}</td>
              <td className="px-3 py-2 font-mono text-xs">{p.gatewayReference ?? '—'}</td>
              <td className="px-3 py-2 text-xs">{dt(p.createdAt)}</td>
              <td className="px-3 py-2 text-xs text-red-700">{p.failureReason}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </div>
  );
}

export function RefundsPage() {
  const { can } = useAdmin();
  const [rows, setRows] = useState<{ refund: any; reference: string; gateway: string | null; merchantReference: string | null }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [refs, setRefs] = useState<Record<string, string>>({});
  const load = useCallback(() => get('/refunds').then((r) => setRows(r.refunds)).catch((e) => setErr(e.message)), []);
  useEffect(() => {
    void load();
  }, [load]);
  const process = async (id: string) => {
    try {
      await post(`/refunds/${id}/process`, { gatewayReference: refs[id] });
      await load();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold text-ink">Refunds</h1>
      <p className="text-sm text-ink-soft">Neither Buddha Air nor the payment API exposes an automated refund here. Execute the refund in the gateway's merchant portal, then record its reference.</p>
      <ErrorNote msg={err} />
      <Panel>
        <Table head={['Booking', 'Status', 'Amount', 'Gateway / payment', 'Reason', 'Created', 'Action']} empty={rows?.length === 0}>
          {rows?.map(({ refund: r, reference, gateway, merchantReference }) => (
            <tr key={r.id}>
              <td className="px-3 py-2 font-bold">
                <Link to={`/bookings/${reference}`} className="text-brand-700">
                  {reference}
                </Link>
              </td>
              <td className="px-3 py-2">
                <Status s={r.status} />
              </td>
              <td className="px-3 py-2 tabular">{npr(r.amount)}</td>
              <td className="px-3 py-2 text-xs">
                {gateway} <span className="font-mono">{merchantReference}</span>
              </td>
              <td className="px-3 py-2 text-xs">{r.reason}</td>
              <td className="px-3 py-2 text-xs">{dt(r.createdAt)}</td>
              <td className="px-3 py-2">
                {r.status === 'PENDING' && can('FINANCE') ? (
                  <div className="flex gap-2">
                    <input placeholder="Gateway refund ref" value={refs[r.id] ?? ''} onChange={(e) => setRefs({ ...refs, [r.id]: e.target.value })} className="h-9 w-40 rounded-lg border border-line px-2 text-xs" />
                    <Btn disabled={(refs[r.id] ?? '').length < 3} onClick={() => process(r.id)}>
                      Mark processed
                    </Btn>
                  </div>
                ) : (
                  <span className="font-mono text-xs">{r.gatewayReference ?? ''}</span>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Panel>
    </div>
  );
}

export function ApiLogsPage() {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<{ total: number; logs: any[]; summary24h: any[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    get(`/api-logs?${params}`).then(setData).catch((e) => setErr(e.message));
  }, [params]);
  const setFilter = (k: string, v: string) =>
    setParams((p) => {
      if (v) p.set(k, v);
      else p.delete(k);
      p.delete('page');
      return p;
    });
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold text-ink">Integration monitoring</h1>
      <ErrorNote msg={err} />
      <Panel title="Last 24 hours">
        <Table head={['Provider', 'Operation', 'Outcome', 'Calls', 'Avg ms']} empty={data?.summary24h.length === 0}>
          {data?.summary24h.map((s) => (
            <tr key={`${s.provider}${s.operation}${s.outcome}`}>
              <td className="px-3 py-2">{s.provider}</td>
              <td className="px-3 py-2">{s.operation}</td>
              <td className="px-3 py-2">
                <Status s={s.outcome} />
              </td>
              <td className="px-3 py-2 tabular">{s.count}</td>
              <td className="px-3 py-2 tabular">{s.avgMs}</td>
            </tr>
          ))}
        </Table>
      </Panel>
      <div className="flex flex-wrap gap-2">
        <select value={params.get('outcome') ?? ''} onChange={(e) => setFilter('outcome', e.target.value)} className="h-9 rounded-lg border border-line px-2 text-sm">
          <option value="">All outcomes</option>
          {['FAILED', 'SUCCESS', 'HTTP_ERROR', 'TIMEOUT', 'NETWORK_ERROR', 'INVALID_RESPONSE', 'AUTH_FAILED'].map((o) => (
            <option key={o} value={o}>
              {o === 'FAILED' ? 'Any failure' : o}
            </option>
          ))}
        </select>
        <select value={params.get('provider') ?? ''} onChange={(e) => setFilter('provider', e.target.value)} className="h-9 rounded-lg border border-line px-2 text-sm">
          <option value="">All providers</option>
          {['buddha-air', 'esewa', 'khalti'].map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </div>
      <Panel title={data ? `${data.total} call(s) — payloads masked` : 'Loading…'}>
        <Table head={['Time', 'Provider', 'Operation', 'Outcome', 'HTTP', 'ms', 'Error', '']} empty={data?.logs.length === 0}>
          {data?.logs.map((c) => (
            <Fragment key={c.id}>
              <tr>
                <td className="px-3 py-2 text-xs">{dt(c.createdAt)}</td>
                <td className="px-3 py-2">{c.provider}</td>
                <td className="px-3 py-2">{c.operation}</td>
                <td className="px-3 py-2">
                  <Status s={c.outcome} />
                </td>
                <td className="px-3 py-2">{c.responseStatus ?? '—'}</td>
                <td className="px-3 py-2 tabular">{c.durationMs ?? '—'}</td>
                <td className="max-w-xs truncate px-3 py-2 text-xs text-red-700" title={c.errorMessage ?? ''}>
                  {c.errorMessage}
                </td>
                <td className="px-3 py-2">
                  <button className="text-xs font-semibold text-brand-700" onClick={() => setOpen(open === c.id ? null : c.id)}>
                    {open === c.id ? 'Hide' : 'View'}
                  </button>
                </td>
              </tr>
              {open === c.id && (
                <tr>
                  <td colSpan={8} className="px-3 pb-3">
                    <p className="mb-2 break-all font-mono text-xs text-ink-soft">
                      {c.method} {c.url}
                    </p>
                    <div className="grid gap-2 lg:grid-cols-2">
                      <Json value={c.requestBody} />
                      <Json value={c.responseBody} />
                    </div>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </Table>
      </Panel>
    </div>
  );
}

export function SystemPage() {
  const { can } = useAdmin();
  const [s, setS] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    get('/system').then(setS).catch((e) => setErr(e.message));
  }, []);
  const run = async (path: string) => {
    setErr(null);
    try {
      setMsg(JSON.stringify(await post(path)));
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  if (!s) return err ? <ErrorNote msg={err} /> : null;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold text-ink">System</h1>
      <ErrorNote msg={err} />
      {msg && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{msg}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Airline providers">
          {s.airlines.map((a: any) => (
            <div key={a.code} className="space-y-2 text-sm">
              <p>
                <b>{a.name}</b> ({a.code}) — <Status s={a.configured ? 'SUCCESS' : 'FAILED'} /> {a.configured ? a.environment : 'not configured'}
              </p>
              <Json value={a.capabilities} />
            </div>
          ))}
        </Panel>
        <Panel title="Payment gateways & services">
          <ul className="space-y-1 text-sm">
            {s.paymentGateways.map((g: any) => (
              <li key={g.code}>
                <Status s={g.configured ? 'SUCCESS' : 'FAILED'} /> {g.name} · {g.environment}
              </li>
            ))}
            <li>
              <Status s={s.email.configured ? 'SUCCESS' : 'FAILED'} /> Email (SMTP)
            </li>
            <li>
              <Status s={s.jobs.enabled ? 'SUCCESS' : 'FAILED'} /> Reconciliation worker every {s.jobs.intervalSeconds}s
            </li>
          </ul>
          <p className="mt-4 text-xs font-semibold uppercase text-ink-faint">Pricing policy</p>
          <Json value={s.pricing} />
        </Panel>
      </div>
      {can('OPERATIONS') && (
        <Panel title="Maintenance">
          <div className="flex flex-wrap gap-2">
            <Btn variant="secondary" onClick={() => run('/system/sync-airports')}>
              Sync airports from airline
            </Btn>
            <Btn variant="secondary" onClick={() => run('/system/run-jobs')}>
              Run reconciliation now
            </Btn>
          </div>
        </Panel>
      )}
    </div>
  );
}

export function UsersPage() {
  const [users, setUsers] = useState<any[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState({ email: '', fullName: '', role: 'SUPPORT', password: '' });
  const load = useCallback(() => get('/users').then((r) => setUsers(r.users)).catch((e) => setErr(e.message)), []);
  useEffect(() => {
    void load();
  }, [load]);
  const create = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      await post('/users', f);
      setF({ email: '', fullName: '', role: 'SUPPORT', password: '' });
      await load();
    } catch (e2) {
      setErr((e2 as Error).message);
    }
  };
  const patch = async (id: string, body: unknown) => {
    try {
      await api('PATCH', `/users/${id}`, body);
      await load();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold text-ink">Staff accounts</h1>
      <ErrorNote msg={err} />
      <Panel title="Add staff">
        <form onSubmit={create} className="flex flex-wrap items-end gap-2">
          <input required placeholder="Email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className="h-9 rounded-lg border border-line px-2 text-sm" />
          <input required placeholder="Full name" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} className="h-9 rounded-lg border border-line px-2 text-sm" />
          <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} className="h-9 rounded-lg border border-line px-2 text-sm">
            {['SUPPORT', 'OPERATIONS', 'FINANCE', 'SUPER_ADMIN'].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          <input required minLength={12} placeholder="Temporary password (12+)" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} className="h-9 rounded-lg border border-line px-2 text-sm" />
          <Btn type="submit">Create</Btn>
        </form>
      </Panel>
      <Panel>
        <Table head={['Email', 'Name', 'Role', 'Active', 'Last login', '']}>
          {users?.map((u) => (
            <tr key={u.id}>
              <td className="px-3 py-2">{u.email}</td>
              <td className="px-3 py-2">{u.fullName}</td>
              <td className="px-3 py-2">
                <select value={u.role} onChange={(e) => patch(u.id, { role: e.target.value })} className="h-8 rounded border border-line px-1 text-xs">
                  {['SUPPORT', 'OPERATIONS', 'FINANCE', 'SUPER_ADMIN'].map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </td>
              <td className="px-3 py-2">{u.isActive ? 'Yes' : 'No'}</td>
              <td className="px-3 py-2 text-xs">{dt(u.lastLoginAt)}</td>
              <td className="px-3 py-2">
                <Btn variant={u.isActive ? 'danger' : 'secondary'} onClick={() => patch(u.id, { isActive: !u.isActive })}>
                  {u.isActive ? 'Disable' : 'Enable'}
                </Btn>
              </td>
            </tr>
          ))}
        </Table>
      </Panel>
    </div>
  );
}
