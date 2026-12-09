import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CalendarDays, CreditCard, Mail, MapPin, Phone, Plane, Repeat, Ticket, UserCheck, UserRound, Users, XCircle } from 'lucide-react';
import { cx } from '@eyatra/ui';
import { ago, d, get, npr } from '../api';
import { DataTable, ErrorNote, Loading, PageHeader, Pagination, Panel, SearchBox, StatCard, Tabs, Tag } from '../ui';
import { bookingColumns } from './Bookings';
import type { BookingRow } from './Dashboard';

interface CustomerRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  city?: string | null;
  registered: boolean;
  createdAt: string;
  bookings: number;
  ticketed: number;
  totalSpent: number;
  totalSpentUsd?: number;
  lastBookingAt: string | null;
  favouriteRoute?: string | null;
}

function Avatar({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  const initials = name.split(' ').map((w) => w[0]).slice(0, 2).join('');
  const hue = [...name].reduce((s, c) => s + c.charCodeAt(0), 0) % 4;
  const tones = ['bg-brand-100 text-brand-800', 'bg-marigold-100 text-marigold-700', 'bg-sky-100 text-sky-700', 'bg-rhodo-100 text-rhodo-700'];
  return <span className={cx('flex shrink-0 items-center justify-center rounded-full font-bold', tones[hue], size === 'lg' ? 'h-16 w-16 text-xl' : 'h-9 w-9 text-xs')}>{initials}</span>;
}

export function CustomersPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [data, setData] = useState<{ total: number; customers: CustomerRow[]; stats?: { total: number; registered: number; repeat: number } } | null>(null);
  const [err, setErr] = useState<{ status?: number; message: string } | null>(null);
  const page = Number(params.get('page') ?? 1);
  const seg = params.get('segment') ?? '';

  useEffect(() => {
    setData(null);
    const s = new URLSearchParams(params);
    s.set('pageSize', '20');
    get(`/customers?${s}`).then(setData).catch((e) => setErr({ status: e.status, message: e.message }));
  }, [params]);

  return (
    <div>
      <PageHeader title="Customers" subtitle="Everyone who has booked with eYatra — registered members and guest bookers." />
      {data?.stats && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
          <StatCard label="Customers" value={data.stats.total.toLocaleString()} icon={<Users className="h-4 w-4" />} />
          <StatCard label="Registered accounts" value={data.stats.registered.toLocaleString()} icon={<UserCheck className="h-4 w-4" />} tone="success" hint={`${Math.round((data.stats.registered / Math.max(1, data.stats.total)) * 100)}% of customers`} />
          <StatCard label="Repeat bookers" value={data.stats.repeat.toLocaleString()} icon={<Repeat className="h-4 w-4" />} tone="info" hint="2+ bookings" />
        </div>
      )}
      <Panel flush>
        <div className="px-3 pt-1">
          <Tabs value={seg} onChange={(v) => setParams(v ? { segment: v } : {})} tabs={[{ value: '', label: 'All' }, { value: 'registered', label: 'Registered' }, { value: 'guest', label: 'Guest' }, { value: 'frequent', label: 'Frequent (5+)' }]} />
        </div>
        <div className="border-b border-line p-3">
          <SearchBox value={q} onChange={setQ} onSubmit={() => setParams({ ...(seg ? { segment: seg } : {}), ...(q ? { q } : {}) })} placeholder="Name, email or phone…" />
        </div>
        {err && <ErrorNote msg={err.message} />}
        {!data ? (
          <Loading rows={8} />
        ) : (
          <>
            <DataTable
              rows={data.customers}
              rowKey={(c) => c.id}
              onRowClick={(c) => navigate(`/customers/${c.id}`)}
              cardTitle={(c) => c.name}
              columns={[
                { key: 'name', label: 'Customer', hideOnCard: true, sort: (c) => c.name, render: (c) => <span className="flex items-center gap-3"><Avatar name={c.name} /><span><span className="block font-bold text-ink">{c.name}</span><span className="text-xs text-ink-faint">{c.id}</span></span></span> },
                { key: 'contact', label: 'Contact', render: (c) => <span className="text-xs"><span className="block text-ink">{c.email}</span><span className="text-ink-faint">{c.phone}</span></span> },
                { key: 'type', label: 'Type', render: (c) => <Tag tone={c.registered ? 'brand' : 'neutral'}>{c.registered ? 'Registered' : 'Guest'}</Tag> },
                { key: 'b', label: 'Bookings', className: 'text-center', sort: (c) => c.bookings, render: (c) => <span className="font-bold tabular">{c.bookings}</span> },
                { key: 'route', label: 'Top route', render: (c) => c.favouriteRoute ?? '—' },
                { key: 'spent', label: 'Lifetime value', className: 'text-right', sort: (c) => c.totalSpent, render: (c) => <span className="font-semibold tabular">{c.totalSpent > 0 || !c.totalSpentUsd ? npr(c.totalSpent) : ''}{c.totalSpentUsd ? <>{c.totalSpent > 0 ? ' + ' : ''}{npr(c.totalSpentUsd, 'USD')}</> : null}</span> },
                { key: 'last', label: 'Last booking', sort: (c) => c.lastBookingAt ?? '', render: (c) => <span className="text-ink-soft">{c.lastBookingAt ? ago(c.lastBookingAt) : 'No bookings yet'}</span> },
              ]}
            />
            <Pagination page={page} pageSize={20} total={data.total} onPage={(p) => setParams({ ...Object.fromEntries(params), page: String(p) })} />
          </>
        )}
      </Panel>
    </div>
  );
}

const ACT_ICON: Record<string, typeof Plane> = { booking: Plane, payment: CreditCard, ticket: Ticket, cancel: XCircle, account: UserRound };

export function CustomerDetailPage() {
  const { id = '' } = useParams();
  const [data, setData] = useState<{ customer: CustomerRow; bookings: BookingRow[]; activity: { at: string; type: string; text: string }[] } | null>(null);
  const [err, setErr] = useState<{ status?: number; message: string } | null>(null);
  useEffect(() => {
    get(`/customers/${id}`).then(setData).catch((e) => setErr({ status: e.status, message: e.message }));
  }, [id]);
  if (err) return <ErrorNote msg={err.status === 404 ? 'Customer not found.' : err.message} />;
  if (!data) return <Loading rows={6} />;
  const c = data.customer;
  return (
    <div className="space-y-4">
      <PageHeader title={c.name} crumbs={[['Customers', '/customers'], [c.name]]} />
      <div className="grid gap-4 xl:grid-cols-[360px_1fr]">
        <div className="space-y-4">
          <Panel>
            <div className="flex items-center gap-4">
              <Avatar name={c.name} size="lg" />
              <div>
                <p className="text-lg font-extrabold text-ink">{c.name}</p>
                <p className="text-xs text-ink-faint">{c.id}</p>
                <Tag tone={c.registered ? 'brand' : 'neutral'}>{c.registered ? 'Registered member' : 'Guest booker'}</Tag>
              </div>
            </div>
            <ul className="mt-5 space-y-2.5 text-sm">
              <li className="flex items-center gap-2 text-ink">
                <Mail className="h-4 w-4 text-ink-faint" /> {c.email}
              </li>
              <li className="flex items-center gap-2 text-ink">
                <Phone className="h-4 w-4 text-ink-faint" /> {c.phone}
              </li>
              {c.city && (
                <li className="flex items-center gap-2 text-ink">
                  <MapPin className="h-4 w-4 text-ink-faint" /> {c.city}
                </li>
              )}
              <li className="flex items-center gap-2 text-ink">
                <CalendarDays className="h-4 w-4 text-ink-faint" /> Customer since {d(c.createdAt)}
              </li>
            </ul>
          </Panel>
          <div className="grid grid-cols-2 gap-3">
            <StatCard label="Bookings" value={c.bookings} />
            <StatCard label="Ticketed" value={c.ticketed} tone="success" />
            <StatCard label="Lifetime value" value={c.totalSpentUsd ? [c.totalSpent > 0 ? npr(c.totalSpent) : '', npr(c.totalSpentUsd, 'USD')].filter(Boolean).join(' + ') : npr(c.totalSpent)} />
            <StatCard label="Top route" value={<span className="text-lg">{c.favouriteRoute ?? '—'}</span>} />
          </div>
          <Panel title="Customer activity">
            <ol className="relative space-y-4 border-l border-line pl-5">
              {data.activity.map((a, i) => {
                const I = ACT_ICON[a.type] ?? Plane;
                return (
                  <li key={i} className="relative">
                    <span className="absolute -left-[29px] flex h-6 w-6 items-center justify-center rounded-full bg-white ring-1 ring-line">
                      <I className="h-3 w-3 text-brand-600" />
                    </span>
                    <p className="text-sm text-ink">{a.text}</p>
                    <p className="text-xs text-ink-faint">{ago(a.at)}</p>
                  </li>
                );
              })}
            </ol>
          </Panel>
        </div>
        <Panel title={`Booking history · ${data.bookings.length}`} flush>
          <DataTable rows={data.bookings} rowKey={(r) => r.reference} columns={bookingColumns.filter((x) => !['cust', 'airline'].includes(x.key))} cardTitle={(r) => <Link to={`/bookings/${r.reference}`}>{r.reference}</Link>} />
        </Panel>
      </div>
    </div>
  );
}
