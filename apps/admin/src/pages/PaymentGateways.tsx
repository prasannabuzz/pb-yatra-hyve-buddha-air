import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, KeyRound, Lock, Settings2, ShieldCheck } from 'lucide-react';
import { ApiError, get, put } from '../api';
import { useAdmin } from '../context';
import { Btn, Drawer, ErrorNote, Loading, PageHeader, Panel, StatCard, Tag, cx } from '../ui';
import { Gateway } from './Payments';

/* --------------------------------------------------------------- types */

type Env = 'sandbox' | 'production';
interface FieldDef {
  key: string;
  label: string;
  scope: 'env' | 'common';
  kind: 'text' | 'secret' | 'pem' | 'select' | 'multiselect';
  required?: boolean;
  help?: string;
  placeholder?: string;
  options?: { value: string; label: string }[];
}
interface EnvView {
  fields: Record<string, { value: string | null; set: boolean }>;
  missing: string[];
}
export interface GatewayView {
  code: string;
  name: string;
  region: 'nepal' | 'international';
  description: string;
  currencies: string[];
  enabled: boolean;
  environment: Env;
  envLabels: Record<Env, string>;
  state: 'LIVE' | 'TEST' | 'INCOMPLETE' | 'DISABLED';
  ready: boolean;
  warnings: string[];
  source: 'db' | 'env' | 'default';
  sharesCredentialsWith: string | null;
  docsUrl: string | null;
  registerUrls: { label: string; url: string }[];
  fields: FieldDef[];
  common: Record<string, string | string[]>;
  sandbox: EnvView;
  production: EnvView;
  updatedAt: string | null;
  updatedBy: string | null;
}

const STATE: Record<GatewayView['state'], { label: string; tone: 'success' | 'info' | 'warning' | 'neutral'; hint: string }> = {
  LIVE: { label: 'Live', tone: 'success', hint: 'Offered to customers · production credentials' },
  TEST: { label: 'Test mode', tone: 'info', hint: 'Offered to customers · sandbox credentials, no real money' },
  INCOMPLETE: { label: 'Needs setup', tone: 'warning', hint: 'Enabled but credentials are incomplete — hidden from customers' },
  DISABLED: { label: 'Disabled', tone: 'neutral', hint: 'Not offered to customers' },
};

const fieldLabel = (g: GatewayView, key: string) => {
  const [shared, k] = key.includes('.') ? key.split('.') : [null, key];
  return (shared ? `${shared} ` : '') + (g.fields.find((f) => f.key === k)?.label ?? k);
};

/* ------------------------------------------------------------ switch */

function Switch({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} className={cx('relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50', on ? 'bg-emerald-500' : 'bg-line-strong')}>
      <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all', on ? 'left-[22px]' : 'left-0.5')} />
    </button>
  );
}

/* ------------------------------------------------------- editor drawer */

function Editor({ g, canEdit, onClose, onSaved }: { g: GatewayView; canEdit: boolean; onClose: () => void; onSaved: (g: GatewayView) => void }) {
  const [enabled, setEnabled] = useState(g.enabled);
  const [environment, setEnvironment] = useState<Env>(g.environment);
  const [tab, setTab] = useState<Env>(g.environment);
  const [values, setValues] = useState<Record<Env, Record<string, string>>>({ sandbox: {}, production: {} });
  const [cleared, setCleared] = useState<Record<Env, Set<string>>>({ sandbox: new Set(), production: new Set() });
  const [common, setCommon] = useState<Record<string, string | string[]>>(g.common);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const envFields = g.fields.filter((f) => f.scope === 'env');
  const commonFields = g.fields.filter((f) => f.scope === 'common');
  const view = g[tab];

  const save = async () => {
    setBusy(true);
    setErr(null);
    setFieldErrors({});
    const payload: Record<string, unknown> = { enabled, environment, common };
    for (const env of ['sandbox', 'production'] as Env[]) {
      const out: Record<string, string | null> = {};
      for (const [k, v] of Object.entries(values[env])) {
        const secret = envFields.find((f) => f.key === k)?.kind !== 'text';
        if (!secret || v !== '') out[k] = v; // a blank secret means "keep"; a blank plain field means "clear"
      }
      for (const k of cleared[env]) out[k] = null;
      // Non-secret fields are always sent so edits (and blanking) apply; unchanged ones are idempotent.
      payload[env] = out;
    }
    try {
      const r = await put<{ gateway: GatewayView }>(`/payment-gateways/${g.code}`, payload);
      onSaved(r.gateway);
      onClose();
    } catch (e) {
      if (e instanceof ApiError) {
        setErr(e.message);
        setFieldErrors((e.details?.fields as Record<string, string>) ?? {});
        const bad = Object.keys(e.details?.fields ?? {});
        if (bad.length && !bad.some((k) => k.startsWith(`${tab}.`))) setTab(bad[0].startsWith('production.') ? 'production' : 'sandbox');
      } else setErr('Could not save');
    } finally {
      setBusy(false);
    }
  };

  const input = 'mt-1 h-9 w-full rounded-lg border border-line-strong px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100 disabled:bg-mist';

  return (
    <Drawer
      open
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <Gateway code={g.code} />
        </span>
      }
      footer={
        <div className="flex items-center justify-between gap-3">
          <p className="flex items-center gap-1.5 text-xs text-ink-faint">
            <Lock className="h-3.5 w-3.5" /> Secrets are encrypted at rest and never shown again.
          </p>
          <div className="flex gap-2">
            <Btn variant="secondary" onClick={onClose}>
              {canEdit ? 'Cancel' : 'Close'}
            </Btn>
            {canEdit && (
              <Btn onClick={save} loading={busy}>
                Save changes
              </Btn>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-5 p-1">
        <p className="text-sm text-ink-soft">{g.description}</p>
        {!canEdit && (
          <p className="flex items-center gap-2 rounded-lg bg-mist px-3 py-2 text-sm text-ink-soft">
            <Lock className="h-4 w-4" /> Only a Super Admin can change payment credentials.
          </p>
        )}
        <ErrorNote msg={err} />

        <div className="flex items-center justify-between rounded-xl bg-cloud p-4 ring-1 ring-line">
          <div>
            <p className="font-bold text-ink">Offer to customers</p>
            <p className="text-xs text-ink-faint">Customers only see this method when it is enabled and its credentials are complete.</p>
          </div>
          <Switch on={enabled} onChange={setEnabled} disabled={!canEdit} label={`Enable ${g.name}`} />
        </div>

        <div>
          <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-ink-faint">Active environment</p>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Active environment">
            {(['sandbox', 'production'] as Env[]).map((e) => (
              <button key={e} type="button" role="radio" aria-checked={environment === e} disabled={!canEdit} onClick={() => (setEnvironment(e), setTab(e))} className={cx('rounded-xl p-3 text-left ring-1 transition disabled:opacity-60', environment === e ? 'bg-brand-50 ring-2 ring-brand-500' : 'ring-line hover:ring-brand-300')}>
                <span className="block text-sm font-bold capitalize text-ink">{e === 'sandbox' ? 'Sandbox / test' : 'Production'}</span>
                <span className="block text-[11px] text-ink-faint">{g.envLabels[e]}</span>
              </button>
            ))}
          </div>
          {environment === 'production' && <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-rhodo-700"><AlertTriangle className="h-3.5 w-3.5" /> Production charges real money.</p>}
        </div>

        {commonFields.map((f) => (
          <div key={f.key}>
            <p className="text-sm font-semibold text-ink-soft">
              {f.label} {f.required && <span className="text-rhodo-600">*</span>}
            </p>
            {f.kind === 'select' ? (
              <select disabled={!canEdit} className={input} value={String(common[f.key] ?? '')} onChange={(e) => setCommon({ ...common, [f.key]: e.target.value })}>
                <option value="">Select…</option>
                {f.options!.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <div className="mt-1.5 flex flex-wrap gap-2">
                {f.options!.map((o) => {
                  const cur = (common[f.key] as string[]) ?? [];
                  const on = cur.includes(o.value);
                  return (
                    <button key={o.value} type="button" disabled={!canEdit} aria-pressed={on} onClick={() => setCommon({ ...common, [f.key]: on ? cur.filter((x) => x !== o.value) : [...cur, o.value] })} className={cx('rounded-full px-3 py-1 text-xs font-bold ring-1 transition disabled:opacity-60', on ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-ink-soft ring-line-strong hover:ring-brand-300')}>
                      {o.label}
                    </button>
                  );
                })}
              </div>
            )}
            {f.help && <p className="mt-1 text-xs text-ink-faint">{f.help}</p>}
            {fieldErrors[f.key] && <p className="mt-1 text-xs font-semibold text-rhodo-600">{fieldErrors[f.key]}</p>}
          </div>
        ))}

        {g.sharesCredentialsWith ? (
          <div className="rounded-xl bg-sky-50 p-4 text-sm text-sky-800 ring-1 ring-sky-100">
            <p className="flex items-center gap-2 font-bold"><KeyRound className="h-4 w-4" /> Uses {g.sharesCredentialsWith === 'stripe' ? 'Stripe' : g.sharesCredentialsWith} credentials</p>
            <p className="mt-1 text-xs">Credentials are managed on the Stripe gateway for the active environment. {g[environment].missing.length ? 'Currently missing: ' + g[environment].missing.map((k) => fieldLabel(g, k)).join(', ') + '.' : 'They are complete.'}</p>
          </div>
        ) : (
          envFields.length > 0 && (
            <div>
              <div className="mb-3 flex gap-1 rounded-lg bg-mist p-1" role="tablist">
                {(['sandbox', 'production'] as Env[]).map((e) => (
                  <button key={e} role="tab" aria-selected={tab === e} onClick={() => setTab(e)} className={cx('flex-1 rounded-md px-3 py-1.5 text-sm font-semibold capitalize', tab === e ? 'bg-white text-ink shadow-sm' : 'text-ink-soft')}>
                    {e === 'sandbox' ? 'Sandbox credentials' : 'Production credentials'}
                    {g[e].missing.length === 0 ? <CheckCircle2 className="ml-1.5 inline h-3.5 w-3.5 text-emerald-600" aria-label="complete" /> : null}
                  </button>
                ))}
              </div>
              <div className="space-y-3.5">
                {envFields.map((f) => {
                  const cur = view.fields[f.key];
                  const secret = f.kind === 'secret' || f.kind === 'pem';
                  const fe = fieldErrors[`${tab}.${f.key}`];
                  const val = values[tab][f.key] ?? (secret ? '' : (cur?.value ?? ''));
                  const isCleared = cleared[tab].has(f.key);
                  const set = (v: string) => setValues({ ...values, [tab]: { ...values[tab], [f.key]: v } });
                  return (
                    <label key={f.key} className="block text-sm font-semibold text-ink-soft">
                      <span className="flex items-center justify-between">
                        <span>
                          {f.label} {f.required && <span className="text-rhodo-600">*</span>}
                        </span>
                        {secret && cur?.set && !isCleared && <Tag tone="success">Saved</Tag>}
                        {isCleared && <Tag tone="warning">Will be removed</Tag>}
                      </span>
                      {f.kind === 'pem' ? (
                        <textarea disabled={!canEdit} rows={4} spellCheck={false} autoComplete="off" className={cx(input, 'h-auto py-2 font-mono text-xs')} placeholder={cur?.set ? '•••••••• saved — paste a new key to replace' : '-----BEGIN PRIVATE KEY-----'} value={val} onChange={(e) => set(e.target.value)} />
                      ) : (
                        <input disabled={!canEdit} type={secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} className={input} placeholder={secret ? (cur?.set ? '•••••••• saved — type to replace' : f.placeholder) : f.placeholder} value={val} onChange={(e) => set(e.target.value)} />
                      )}
                      {f.help && <span className="mt-1 block text-xs font-normal text-ink-faint">{f.help}</span>}
                      {fe && <span className="mt-1 block text-xs font-semibold text-rhodo-600">{fe}</span>}
                      {secret && cur?.set && canEdit && (
                        <button type="button" className="mt-1 text-xs font-semibold text-rhodo-700 hover:underline" onClick={() => setCleared({ ...cleared, [tab]: new Set(isCleared ? [...cleared[tab]].filter((k) => k !== f.key) : [...cleared[tab], f.key]) })}>
                          {isCleared ? 'Keep saved value' : 'Remove saved value'}
                        </button>
                      )}
                    </label>
                  );
                })}
              </div>
              {view.missing.length > 0 && <p className="mt-3 text-xs text-marigold-700">Missing for {tab}: {view.missing.map((k) => fieldLabel(g, k)).join(', ')}</p>}
            </div>
          )
        )}

        {g.registerUrls.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-ink-faint">Register these URLs with {g.name}</p>
            <ul className="space-y-1.5">
              {g.registerUrls.map((u) => (
                <li key={u.url} className="flex items-center gap-2 rounded-lg bg-cloud px-3 py-2 ring-1 ring-line">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-bold text-ink-faint">{u.label}</span>
                    <span className="block truncate font-mono text-xs text-ink">{u.url}</span>
                  </span>
                  <button type="button" aria-label={`Copy ${u.label}`} className="rounded p-1.5 text-ink-faint hover:bg-white hover:text-ink" onClick={() => void navigator.clipboard?.writeText(u.url)}>
                    <Copy className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {g.docsUrl && (
          <a href={g.docsUrl} target="_blank" rel="noreferrer noopener" className="inline-block text-sm font-semibold text-brand-700 hover:underline">
            {g.name} developer documentation ↗
          </a>
        )}
        {g.source === 'env' && <p className="text-xs text-ink-faint">Currently configured from server environment variables. Saving here moves it to managed (encrypted) settings.</p>}
      </div>
    </Drawer>
  );
}

/* ---------------------------------------------------------------- page */

export function PaymentGatewaysPage() {
  const { can } = useAdmin();
  const canEdit = can();
  const [gateways, setGateways] = useState<GatewayView[] | null>(null);
  const [simulated, setSimulated] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => get<{ gateways: GatewayView[]; simulatedGateway: boolean }>('/payment-gateways').then((r) => (setGateways(r.gateways), setSimulated(r.simulatedGateway))).catch((e) => setErr(e.message)), []);
  useEffect(() => void load(), [load]);
  const replace = (g: GatewayView) => setGateways((all) => all?.map((x) => (x.code === g.code ? g : x)) ?? null);

  const toggle = async (g: GatewayView, enabled: boolean) => {
    setBusy(g.code);
    setErr(null);
    try {
      replace((await put<{ gateway: GatewayView }>(`/payment-gateways/${g.code}`, { enabled })).gateway);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not update');
      if (enabled) setEditing(g.code);
    } finally {
      setBusy(null);
    }
  };

  const counts = useMemo(() => {
    const c = { LIVE: 0, TEST: 0, INCOMPLETE: 0, DISABLED: 0 };
    gateways?.forEach((g) => c[g.state]++);
    return c;
  }, [gateways]);
  const editingGw = gateways?.find((g) => g.code === editing) ?? null;

  const section = (title: string, sub: string, region: GatewayView['region']) => (
    <Panel title={title} subtitle={sub} flush>
      <ul className="divide-y divide-line">
        {gateways!.filter((g) => g.region === region).map((g) => {
          const st = STATE[g.state];
          const missing = g[g.environment].missing;
          return (
            <li key={g.code} className="flex flex-wrap items-center gap-x-5 gap-y-3 p-5">
              <div className="min-w-[10rem] flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base"><Gateway code={g.code} /></span>
                  <Tag tone={st.tone}>{st.label}</Tag>
                  {g.currencies.map((c) => (
                    <Tag key={c}>{c}</Tag>
                  ))}
                </div>
                <p className="mt-1 text-sm text-ink-soft">{g.description}</p>
                <p className="mt-1 text-xs text-ink-faint">
                  {st.hint} · Active environment: <b className="capitalize text-ink-soft">{g.environment}</b>
                  {g.updatedAt ? ` · Updated ${new Date(g.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : g.source === 'env' ? ' · From server environment' : ''}
                </p>
                {g.enabled && missing.length > 0 && <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-marigold-700"><AlertTriangle className="h-3.5 w-3.5" /> Missing {g.environment} credentials: {missing.map((k) => fieldLabel(g, k)).join(', ')}</p>}
                {g.warnings.map((w) => (
                  <p key={w} className="mt-1 flex items-start gap-1.5 text-xs text-ink-soft">
                    <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-faint" /> {w}
                  </p>
                ))}
              </div>
              <div className="flex items-center gap-3">
                <Switch on={g.enabled} onChange={(v) => void toggle(g, v)} disabled={!canEdit || busy === g.code} label={`${g.enabled ? 'Disable' : 'Enable'} ${g.name}`} />
                <Btn variant="secondary" size="sm" onClick={() => setEditing(g.code)}>
                  <Settings2 className="h-3.5 w-3.5" /> {canEdit ? 'Configure' : 'View'}
                </Btn>
              </div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Payment gateways" subtitle="Enable payment methods, manage credentials and switch between sandbox and production. Customers only see methods that are enabled and fully configured." crumbs={[['Finance'], ['Payment gateways']]} />
      <ErrorNote msg={err} />
      {!gateways ? (
        <Loading rows={6} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Live" value={counts.LIVE} hint="Production, offered to customers" tone="success" />
            <StatCard label="Test mode" value={counts.TEST} hint="Sandbox, offered to customers" tone="info" />
            <StatCard label="Needs setup" value={counts.INCOMPLETE} hint="Enabled, credentials incomplete" tone="warning" />
            <StatCard label="Disabled" value={counts.DISABLED} hint="Hidden from customers" />
          </div>
          {simulated && <p className="rounded-lg bg-marigold-50 px-4 py-2.5 text-sm text-marigold-800">The simulated “Test payment” gateway is active on this server (development only). It is controlled by DEV_PAYMENT_GATEWAY_ENABLED, not here.</p>}
          {section('Nepal payment methods', 'Charged in NPR — offered for Nepali and Indian fares.', 'nepal')}
          {section('International payment methods', 'Charged in USD — offered for foreign-national fares.', 'international')}
        </>
      )}
      {editingGw && <Editor key={editingGw.code + (editingGw.updatedAt ?? '')} g={editingGw} canEdit={canEdit} onClose={() => setEditing(null)} onSaved={replace} />}
    </div>
  );
}
