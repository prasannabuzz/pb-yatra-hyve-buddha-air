import { Fragment, useCallback, useEffect, useState } from 'react';
import { Lock, Plus, ShieldCheck, Unlock } from 'lucide-react';
import {
  CMS_AREAS,
  CMS_CAPABILITIES,
  CMS_ROLES,
  CMS_ROLE_LABELS,
  type CmsArea,
  type CmsCapability,
  type CmsPermissionMatrix,
  type CmsRole,
  type CmsSiteSettings,
} from '@eyatra/shared';
import { ApiError, ago, dt, get, patch, post } from '../api';
import { useCms } from '../context';
import { ImageField } from '../components/MediaPicker';
import { ActivityLine, type Activity } from './Dashboard';
import { Btn, DataTable, ErrorNote, Field, Input, Loading, Modal, Notice, PageHeader, Panel, SearchBox, Select, SelectSm, Tabs, Tag, Toggle, type Column } from '../components/ui';

// ================================================================== users & permissions

interface U {
  id: string;
  email: string;
  fullName: string;
  role: CmsRole;
  isActive: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
}

const AREA_LABEL: Record<CmsArea, string> = { homepage: 'Homepage, hero & features', banners: 'Banners', destinations: 'Destinations', routes: 'Routes', articles: 'Travel inspiration', pages: 'Pages', promotions: 'Promotions', navigation: 'Navigation', footer: 'Footer', seo: 'SEO' };
const CAP_LABEL: Record<CmsCapability, string> = { publish: 'Publish & unpublish', approve: 'Approve content', media: 'Upload & manage media', users: 'Manage users & permissions', settings: 'Change CMS settings', activity: 'View activity logs' };

export function UsersPage() {
  const [tab, setTab] = useState<'users' | 'roles'>('users');
  return (
    <div>
      <PageHeader title="Users & permissions" subtitle="CMS accounts are separate from Operations accounts. Changes are audited." />
      <div className="mb-4">
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'users', label: 'Users' }, { value: 'roles', label: 'Role permissions' }]} />
      </div>
      {tab === 'users' ? <UsersTab /> : <RolesTab />}
    </div>
  );
}

function UsersTab() {
  const { user, toast } = useCms();
  const [rows, setRows] = useState<U[] | null>(null);
  const [edit, setEdit] = useState<U | 'new' | null>(null);
  const load = useCallback(() => {
    get<{ users: U[] }>('/users').then((r) => setRows(r.users)).catch(() => setRows([]));
  }, []);
  useEffect(load, [load]);
  const columns: Column<U>[] = [
    { key: 'name', label: 'Name', render: (u) => <span><span className="block font-semibold text-ink">{u.fullName}{u.id === user.id && <span className="ml-1 text-xs font-normal text-ink-faint">(you)</span>}</span><span className="text-xs text-ink-faint">{u.email}</span></span>, sort: (u) => u.fullName },
    { key: 'role', label: 'Role', render: (u) => <Tag tone={u.role === 'SUPER_ADMIN' ? 'brand' : 'neutral'}>{CMS_ROLE_LABELS[u.role]}</Tag>, sort: (u) => u.role },
    { key: 'status', label: 'Status', render: (u) => (!u.isActive ? <Tag tone="danger">Disabled</Tag> : u.lockedUntil && new Date(u.lockedUntil) > new Date() ? <Tag tone="warning">Locked</Tag> : <Tag tone="success">Active</Tag>) },
    { key: 'login', label: 'Last sign-in', render: (u) => <span className="text-xs text-ink-soft">{u.lastLoginAt ? ago(u.lastLoginAt) : 'Never'}</span>, sort: (u) => u.lastLoginAt ?? '' },
  ];
  return (
    <Panel flush actions={<Btn size="sm" onClick={() => setEdit('new')}><Plus className="h-3.5 w-3.5" /> Add user</Btn>} title="CMS users">
      {!rows ? <Loading /> : <DataTable rows={rows} rowKey={(u) => u.id} columns={columns} onRowClick={setEdit} cardTitle={(u) => u.fullName} />}
      {edit && (
        <UserDialog
          u={edit === 'new' ? null : edit}
          self={edit !== 'new' && edit.id === user.id}
          onClose={() => setEdit(null)}
          onSaved={(m) => {
            toast(m);
            setEdit(null);
            load();
          }}
        />
      )}
    </Panel>
  );
}

function UserDialog({ u, self, onClose, onSaved }: { u: U | null; self: boolean; onClose: () => void; onSaved: (msg: string) => void }) {
  const { user } = useCms();
  const [fullName, setFullName] = useState(u?.fullName ?? '');
  const [email, setEmail] = useState(u?.email ?? '');
  const [role, setRole] = useState<CmsRole>(u?.role ?? 'CONTENT_EDITOR');
  const [isActive, setActive] = useState(u?.isActive ?? true);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const roles = CMS_ROLES.filter((r) => r !== 'SUPER_ADMIN' || user.role === 'SUPER_ADMIN');
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      if (!u) {
        await post('/users', { fullName, email, role, password });
        onSaved(`${fullName} added — share the temporary password securely`);
      } else {
        await patch(`/users/${u.id}`, { fullName, ...(self ? {} : { role, isActive }), ...(password ? { password } : {}) });
        onSaved('User updated');
      }
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={u ? `Edit ${u.fullName}` : 'Add CMS user'}
      footer={
        <>
          {u?.lockedUntil && new Date(u.lockedUntil) > new Date() && (
            <Btn variant="secondary" onClick={async () => (await patch(`/users/${u.id}`, { unlock: true }), onSaved('Account unlocked'))}>
              <Unlock className="h-4 w-4" /> Unlock
            </Btn>
          )}
          <Btn variant="secondary" onClick={onClose}>Cancel</Btn>
          <Btn onClick={save} loading={busy}>{u ? 'Save' : 'Add user'}</Btn>
        </>
      }
    >
      <div className="space-y-4">
        <ErrorNote msg={err} />
        <Field label="Full name" required><Input value={fullName} onChange={(e) => setFullName(e.target.value)} /></Field>
        <Field label="Work email" required><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={!!u} /></Field>
        <Field label="Role" hint={self ? 'You can’t change your own role.' : undefined}>
          <Select value={role} onChange={(e) => setRole(e.target.value as CmsRole)} disabled={self}>
            {roles.map((r) => <option key={r} value={r}>{CMS_ROLE_LABELS[r]}</option>)}
          </Select>
        </Field>
        <Field label={u ? 'Set a new password' : 'Temporary password'} required={!u} hint="At least 12 characters. Ask the user to change it after signing in.">
          <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {u && !self && <Toggle checked={isActive} onChange={setActive} label="Account active" hint="Disabled users are signed out immediately." />}
      </div>
    </Modal>
  );
}

function RolesTab() {
  const { cap, toast } = useCms();
  const [m, setM] = useState<CmsPermissionMatrix | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    get('/permissions').then((r) => setM(r.matrix)).catch(() => undefined);
  }, []);
  if (!m) return <Loading />;
  const editable = cap('users');
  const toggle = (role: CmsRole, key: 'areas' | 'capabilities', v: string) =>
    setM({ ...m, [role]: { ...m[role], [key]: (m[role][key] as string[]).includes(v) ? (m[role][key] as string[]).filter((x) => x !== v) : [...m[role][key], v] } });
  const roles = CMS_ROLES.filter((r) => r !== 'SUPER_ADMIN');
  const cell = (on: boolean, onClick?: () => void) => (
    <td className="px-3 py-2 text-center">
      <input type="checkbox" checked={on} onChange={onClick} disabled={!onClick} className="h-4 w-4 accent-[var(--color-brand-600)]" />
    </td>
  );
  return (
    <div className="space-y-4">
      <Notice>Super Admins always have every permission. Approval is still required before publishing when “Require approval” is on in CMS settings — unless the person can approve.</Notice>
      <Panel flush title="What each role can do" actions={editable && <Btn size="sm" loading={busy} onClick={async () => { setBusy(true); try { setM((await patch('/permissions', { matrix: m })).matrix); toast('Permissions saved — they apply on the next request'); } catch (e) { toast(e instanceof ApiError ? e.message : 'Save failed', 'error'); } finally { setBusy(false); } }}>Save permissions</Btn>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-line bg-cloud text-[11px] uppercase tracking-wider text-ink-faint">
                <th className="px-3 py-2.5 text-left font-bold">Permission</th>
                <th className="px-3 py-2.5 font-bold">{CMS_ROLE_LABELS.SUPER_ADMIN}</th>
                {roles.map((r) => <th key={r} className="px-3 py-2.5 font-bold">{CMS_ROLE_LABELS[r]}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              <tr><td colSpan={5} className="bg-mist/60 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-faint">Edit content</td></tr>
              {CMS_AREAS.map((a) => (
                <tr key={a}>
                  <td className="px-3 py-2 font-semibold text-ink">{AREA_LABEL[a]}</td>
                  {cell(true)}
                  {roles.map((r) => <Fragment key={r}>{cell(m[r].areas.includes(a), editable ? () => toggle(r, 'areas', a) : undefined)}</Fragment>)}
                </tr>
              ))}
              <tr><td colSpan={5} className="bg-mist/60 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-faint">Actions</td></tr>
              {CMS_CAPABILITIES.map((c) => (
                <tr key={c}>
                  <td className="px-3 py-2 font-semibold text-ink">{CAP_LABEL[c]}</td>
                  {cell(true)}
                  {roles.map((r) => <Fragment key={r}>{cell(m[r].capabilities.includes(c), editable ? () => toggle(r, 'capabilities', c) : undefined)}</Fragment>)}
                </tr>
              ))}
              <tr>
                <td className="px-3 py-2 font-semibold text-ink">Only their own / assigned content<p className="text-xs font-normal text-ink-faint">Can only edit items they created or were assigned.</p></td>
                {cell(false)}
                {roles.map((r) => <Fragment key={r}>{cell(m[r].ownOnly, editable ? () => setM({ ...m, [r]: { ...m[r], ownOnly: !m[r].ownOnly } }) : undefined)}</Fragment>)}
              </tr>
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

// ================================================================== activity

export function ActivityPage() {
  const [rows, setRows] = useState<Activity[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [action, setAction] = useState('');
  const [days, setDays] = useState('30');
  useEffect(() => {
    const p = new URLSearchParams({ page: String(page), days, pageSize: '50' });
    if (q) p.set('q', q);
    if (action) p.set('action', action);
    get<{ activity: Activity[]; total: number }>(`/activity?${p}`).then((r) => (setRows(r.activity), setTotal(r.total))).catch(() => setRows([]));
  }, [page, q, action, days]);
  return (
    <div>
      <PageHeader title="Activity logs" subtitle="Every change, publication, upload and sign-in in the CMS." />
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <SearchBox value={q} onChange={(v) => (setQ(v), setPage(1))} placeholder="Search titles, names…" />
          <SelectSm label="Action" value={action} onChange={(v) => (setAction(v), setPage(1))}>
            <option value="">All actions</option>
            <option value="entry.publish">Published</option>
            <option value="entry.unpublish">Unpublished</option>
            <option value="entry.save">Edited</option>
            <option value="entry.submit">Submitted</option>
            <option value="entry.approve">Approved</option>
            <option value="entry.reject">Sent back</option>
            <option value="entry.delete">Deleted</option>
            <option value="media">Media</option>
            <option value="user">Users</option>
            <option value="permissions">Permissions</option>
            <option value="login">Sign-ins</option>
          </SelectSm>
          <SelectSm label="Period" value={days} onChange={(v) => (setDays(v), setPage(1))}>
            <option value="1">Last 24 hours</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="365">Last year</option>
          </SelectSm>
          <span className="ml-auto text-xs text-ink-faint">{total} events</span>
        </div>
        {!rows ? (
          <Loading />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((a) => (
              <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5">
                <ActivityLine a={a} />
                <span className="text-xs text-ink-faint" title={dt(a.createdAt)}>{dt(a.createdAt)}</span>
              </li>
            ))}
            {!rows.length && <li className="px-4 py-10 text-center text-sm text-ink-faint">No activity in this period.</li>}
          </ul>
        )}
        {total > 50 && (
          <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
            <Btn size="sm" variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Btn>
            <Btn size="sm" variant="secondary" disabled={page * 50 >= total} onClick={() => setPage(page + 1)}>Next</Btn>
          </div>
        )}
      </Panel>
    </div>
  );
}

// ================================================================== settings

export function SettingsPage() {
  const { cap, toast } = useCms();
  const [s, setS] = useState<CmsSiteSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    get('/settings').then((r) => setS(r.settings)).catch((e) => setErr(e.message));
  }, []);
  if (!s) return err ? <ErrorNote msg={err} /> : <Loading />;
  const editable = cap('settings');
  const up = (p: Partial<CmsSiteSettings>) => setS({ ...s, ...p });
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      setS((await patch('/settings', s)).settings);
      toast('Settings saved');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="max-w-3xl">
      <PageHeader title="CMS settings" actions={editable && <Btn onClick={save} loading={busy}>Save settings</Btn>} />
      <div className="space-y-4">
        <ErrorNote msg={err} />
        <Panel title="Publishing">
          <Toggle checked={s.requireApproval} onChange={(v) => up({ requireApproval: v })} label="Require approval before publishing" hint="When on, content must be approved by someone with the Approve permission before it can go live." disabled={!editable} />
        </Panel>
        <Panel title="Site defaults" subtitle="Used when a page doesn’t set its own SEO.">
          <div className="space-y-4">
            <Field label="Site name"><Input value={s.siteName} onChange={(e) => up({ siteName: e.target.value })} disabled={!editable} /></Field>
            <Field label="Page title template" hint="%s is replaced by the page title, e.g. “About us · eYatra”."><Input value={s.titleTemplate} onChange={(e) => up({ titleTemplate: e.target.value })} disabled={!editable} /></Field>
            <Field label="Default meta description" count={s.defaultDescription.length} max={170}><Input value={s.defaultDescription} onChange={(e) => up({ defaultDescription: e.target.value })} disabled={!editable} /></Field>
            <ImageField label="Default social share image" value={s.defaultOgImageId ?? null} onChange={(v) => up({ defaultOgImageId: v })} aspect="aspect-[1.91/1]" disabled={!editable} />
          </div>
        </Panel>
        <Panel title="Customer site">
          <Field label="Customer site address" hint="Used for previews and the sitemap."><Input value={s.customerSiteUrl} onChange={(e) => up({ customerSiteUrl: e.target.value })} disabled={!editable} /></Field>
        </Panel>
      </div>
    </div>
  );
}

// ================================================================== my account

export function AccountPage() {
  const { user, toast } = useCms();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="max-w-xl">
      <PageHeader title="My account" />
      <div className="space-y-4">
        <Panel>
          <p className="flex items-center gap-2 font-bold text-ink"><ShieldCheck className="h-4 w-4 text-emerald-600" /> {user.fullName}</p>
          <p className="text-sm text-ink-soft">{user.email} · {CMS_ROLE_LABELS[user.role]}</p>
          <div className="mt-3 flex flex-wrap gap-1">
            {(user.role === 'SUPER_ADMIN' ? CMS_AREAS : user.policy.areas).map((a) => <Tag key={a} tone="brand">{AREA_LABEL[a]}</Tag>)}
            {(user.role === 'SUPER_ADMIN' ? CMS_CAPABILITIES : user.policy.capabilities).map((c) => <Tag key={c}>{CAP_LABEL[c]}</Tag>)}
          </div>
        </Panel>
        <Panel title={<span className="flex items-center gap-1.5"><Lock className="h-4 w-4" /> Change password</span>}>
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setErr(null);
              try {
                await post('/auth/password', { currentPassword: cur, newPassword: next });
                toast('Password changed');
                setCur('');
                setNext('');
              } catch (e2) {
                setErr(e2 instanceof ApiError ? e2.message : 'Failed');
              } finally {
                setBusy(false);
              }
            }}
          >
            <ErrorNote msg={err} />
            <Field label="Current password"><Input type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
            <Field label="New password" hint="At least 12 characters."><Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
            <Btn type="submit" loading={busy} disabled={!cur || next.length < 12}>Change password</Btn>
          </form>
        </Panel>
      </div>
    </div>
  );
}

