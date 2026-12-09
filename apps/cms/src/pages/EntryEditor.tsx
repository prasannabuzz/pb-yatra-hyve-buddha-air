import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Save } from 'lucide-react';
import { CMS_SLUG_TYPES, CMS_TYPE_LABELS, CMS_TYPES, type CmsType } from '@eyatra/shared';
import { ApiError, fromLocalInput, get, patch, post, toLocalInput, type Entry } from '../api';
import { useCms } from '../context';
import { NEW_DATA, TypeForm, previewPath, type Data } from '../components/TypeForms';
import { VersionHistory, WorkflowPanel } from '../components/Workflow';
import { Btn, ErrorNote, Field, Input, Loading, Notice, PageHeader, Panel, Select, Toggle } from '../components/ui';

export const LIST_PATH = (t: CmsType) => (t === 'hero' || t === 'homepage' ? '/homepage' : `/content/${t}`);

interface Draft {
  title: string;
  slug: string | null;
  data: Data;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  assignedTo: string | null;
}

const fromEntry = (e: Entry): Draft => ({ title: e.title, slug: e.slug, data: e.data, startsAt: toLocalInput(e.startsAt), endsAt: toLocalInput(e.endsAt), isActive: e.isActive, assignedTo: e.assignedTo });

/** Hooks for an editor with unsaved-change tracking and save-before-action. */
export function useEntryDraft(initial: Entry | null) {
  const [entry, setEntry] = useState<Entry | null>(initial);
  const [draft, setDraft] = useState<Draft | null>(initial ? fromEntry(initial) : null);
  const base = useRef<string>(initial ? JSON.stringify(fromEntry(initial)) : '');
  const accept = useCallback((e: Entry) => {
    setEntry(e);
    const d = fromEntry(e);
    setDraft(d);
    base.current = JSON.stringify(d);
  }, []);
  const dirty = !!draft && JSON.stringify(draft) !== base.current;
  useEffect(() => {
    if (!dirty) return;
    const h = (ev: BeforeUnloadEvent) => ev.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);
  const save = useCallback(async (): Promise<Entry> => {
    if (!entry || !draft) throw new Error('Nothing to save');
    const r = await patch<{ entry: Entry }>(`/entries/${entry.id}`, {
      title: draft.title,
      slug: CMS_SLUG_TYPES.includes(entry.type) ? draft.slug : undefined,
      data: draft.data,
      startsAt: fromLocalInput(draft.startsAt),
      endsAt: fromLocalInput(draft.endsAt),
      isActive: draft.isActive,
      assignedTo: draft.assignedTo,
      version: entry.version,
    });
    accept(r.entry);
    return r.entry;
  }, [entry, draft, accept]);
  return { entry, draft, setDraft, dirty, save, accept };
}

const WINDOW_TYPES: CmsType[] = ['banner', 'promotion', 'hero'];

export function EntryEditorPage() {
  const { type: rawType, id } = useParams();
  const type = (CMS_TYPES as readonly string[]).includes(rawType ?? '') ? (rawType as CmsType) : null;
  const [entry, setEntry] = useState<Entry | null | undefined>(id === 'new' ? null : undefined);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!id || id === 'new') return setEntry(null);
    get<{ entry: Entry }>(`/entries/${id}`)
      .then((r) => setEntry(r.entry))
      .catch((e) => setErr(e.message));
  }, [id]);
  if (!type) return <ErrorNote msg="Unknown content type" />;
  if (err) return <ErrorNote msg={err} />;
  if (entry === undefined) return <Loading rows={8} />;
  if (entry === null) return <NewEntry type={type} />;
  return <Editor key={entry.id} initial={entry} />;
}

function NewEntry({ type }: { type: CmsType }) {
  const navigate = useNavigate();
  const { toast, canType } = useCms();
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [data, setData] = useState<Data>(NEW_DATA[type] ?? {});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const label = CMS_TYPE_LABELS[type];
  if (!canType(type)) return <ErrorNote msg="You don’t have permission to create this kind of content." />;
  const create = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await post<{ entry: Entry }>('/entries', { type, title, slug: slug || undefined, data });
      toast(`${label.one} created as a draft`);
      navigate(`/content/${type}/${r.entry.id}`, { replace: true });
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not create');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <PageHeader title={`New ${label.one.toLowerCase()}`} crumbs={[[label.many, LIST_PATH(type)], ['New']]} actions={<Btn onClick={create} loading={busy} disabled={title.trim().length < 2}><Save className="h-4 w-4" /> Create draft</Btn>} />
      <div className="max-w-4xl space-y-4">
        <ErrorNote msg={err} />
        <Panel>
          <div className="space-y-5">
            <Field label={type === 'promotion' ? 'Campaign name' : type === 'route' ? 'Route title' : type === 'destination' ? 'Destination name' : 'Title'} required>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus className="h-11 text-base font-semibold" />
            </Field>
            {CMS_SLUG_TYPES.includes(type) && (
              <Field label="URL" hint="Leave empty to generate it from the title.">
                <div className="flex items-center rounded-lg border border-line-strong bg-cloud pl-3 text-sm text-ink-faint focus-within:border-brand-500">
                  {type === 'article' ? '/inspiration/' : '/'}
                  <input value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))} className="h-10 flex-1 bg-transparent px-1 text-ink focus:outline-none" />
                </div>
              </Field>
            )}
            <TypeForm type={type} data={data} set={(p) => setData((d) => ({ ...d, ...p }))} title={title} slug={slug || null} />
          </div>
        </Panel>
      </div>
    </div>
  );
}

function Editor({ initial }: { initial: Entry }) {
  const navigate = useNavigate();
  const { toast, cap } = useCms();
  const { entry, draft, setDraft, dirty, save, accept } = useEntryDraft(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [users, setUsers] = useState<{ id: string; fullName: string }[]>([]);
  useEffect(() => {
    get('/users/directory').then((r) => setUsers(r.users)).catch(() => undefined);
  }, []);
  if (!entry || !draft) return null;
  const type = entry.type;
  const label = CMS_TYPE_LABELS[type];
  const disabled = !entry.canEdit;
  const set = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const doSave = async () => {
    setBusy(true);
    setErr(null);
    try {
      const e = await save();
      toast(e.status === 'DRAFT' && entry.status !== 'DRAFT' ? 'Saved — content changes need to be published again' : 'Saved');
      return e;
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : 'Save failed';
      setErr(msg);
      toast(msg, 'error');
      throw e;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={draft.title || 'Untitled'}
        crumbs={[[label.many, LIST_PATH(type)], [label.one]]}
        actions={
          entry.canEdit && (
            <Btn onClick={() => doSave().catch(() => undefined)} loading={busy} disabled={!dirty}>
              <Save className="h-4 w-4" /> {dirty ? 'Save draft' : 'Saved'}
            </Btn>
          )
        }
      />
      {disabled && <Notice tone="info" className="mb-4">You can view this content but not edit it{entry.assignedToName ? ` (assigned to ${entry.assignedToName})` : ''}.</Notice>}
      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-4">
          <ErrorNote msg={err} />
          <Panel>
            <div className="space-y-5">
              <Field label={type === 'promotion' ? 'Campaign name' : 'Title'} required>
                <Input value={draft.title} onChange={(e) => set({ title: e.target.value })} className="h-11 text-base font-semibold" disabled={disabled} />
              </Field>
              {CMS_SLUG_TYPES.includes(type) && (
                <Field label="URL" hint={entry.publishedSlug && entry.publishedSlug !== draft.slug ? `Live at /${type === 'article' ? 'inspiration/' : ''}${entry.publishedSlug} until you publish. Changing a live URL breaks existing links.` : undefined}>
                  <div className="flex items-center rounded-lg border border-line-strong bg-cloud pl-3 text-sm text-ink-faint focus-within:border-brand-500">
                    {type === 'article' ? '/inspiration/' : '/'}
                    <input value={draft.slug ?? ''} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} className="h-10 flex-1 bg-transparent px-1 text-ink focus:outline-none" disabled={disabled} />
                  </div>
                </Field>
              )}
              <TypeForm type={type} data={draft.data} set={(p) => set({ data: { ...draft.data, ...p } })} title={draft.title} slug={draft.slug} disabled={disabled} />
            </div>
          </Panel>
        </div>
        <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
          <WorkflowPanel
            entry={entry}
            dirty={dirty}
            onChange={accept}
            previewPath={previewPath(type, draft.slug)}
            beforeAction={async () => (dirty && entry.canEdit ? doSave() : null)}
            onDeleted={() => navigate(LIST_PATH(type))}
          />
          <Panel title="Display settings" subtitle="Apply immediately, without re-publishing.">
            <div className="space-y-4">
              <Toggle checked={draft.isActive} onChange={(v) => set({ isActive: v })} label="Active" hint="Turn off to hide the live version without unpublishing." disabled={disabled} />
              {WINDOW_TYPES.includes(type) && (
                <>
                  <Field label="Show from" hint="Optional start date.">
                    <Input type="datetime-local" value={draft.startsAt} onChange={(e) => set({ startsAt: e.target.value })} disabled={disabled} />
                  </Field>
                  <Field label="Show until" hint="After this the item disappears automatically (Expired).">
                    <Input type="datetime-local" value={draft.endsAt} onChange={(e) => set({ endsAt: e.target.value })} min={draft.startsAt || undefined} disabled={disabled} />
                  </Field>
                </>
              )}
              {(cap('approve') || !initial.assignedTo) && (
                <Field label="Assigned to" hint="Content editors can edit items assigned to them.">
                  <Select value={draft.assignedTo ?? ''} onChange={(e) => set({ assignedTo: e.target.value || null })} disabled={disabled || !cap('approve')}>
                    <option value="">Nobody</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>{u.fullName}</option>
                    ))}
                  </Select>
                </Field>
              )}
              {dirty && entry.canEdit && (
                <Btn variant="secondary" className="w-full" onClick={() => doSave().catch(() => undefined)} loading={busy}>
                  Save settings
                </Btn>
              )}
            </div>
          </Panel>
          <VersionHistory entry={entry} onRestored={accept} />
        </aside>
      </div>
    </div>
  );
}
