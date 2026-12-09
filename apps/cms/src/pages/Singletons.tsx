import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowRight, ArrowUp, ChevronRight, CornerDownRight, Eye, EyeOff, GripVertical, Plus, Save, Trash2 } from 'lucide-react';
import { HOME_SECTION_KEYS, HOME_SECTION_LABELS, NAV_INTERNAL_ROUTES, type CmsType, type FooterData, type HomeSection, type NavItem } from '@eyatra/shared';
import { ApiError, get, type Entry } from '../api';
import { useCms } from '../context';
import { ImageField } from '../components/MediaPicker';
import { SeoFields, TextField } from '../components/fields';
import { VersionHistory, WorkflowPanel } from '../components/Workflow';
import { Btn, ErrorNote, Field, Input, Loading, PageHeader, Panel, Select, StatusBadge, cx } from '../components/ui';
import { useEntryDraft } from './EntryEditor';

/** Load a singleton (homepage layout / navigation / footer) and render an editor for it. */
function SingletonEditor({ type, title, subtitle, children, previewPath = '/', extraAside }: { type: CmsType; title: string; subtitle: string; previewPath?: string; extraAside?: ReactNode; children: (p: { data: any; set: (d: any) => void; disabled: boolean }) => ReactNode }) {
  const [initial, setInitial] = useState<Entry | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    get<{ entry: Entry }>(`/singletons/${type}`)
      .then((r) => setInitial(r.entry))
      .catch((e) => setErr(e.message));
  }, [type]);
  if (err) return <ErrorNote msg={err} />;
  if (!initial) return <Loading rows={6} />;
  return <Inner initial={initial} title={title} subtitle={subtitle} previewPath={previewPath} extraAside={extraAside}>{children}</Inner>;
}

function Inner({ initial, title, subtitle, previewPath, extraAside, children }: { initial: Entry; title: string; subtitle: string; previewPath: string; extraAside?: ReactNode; children: (p: { data: any; set: (d: any) => void; disabled: boolean }) => ReactNode }) {
  const { toast } = useCms();
  const { entry, draft, setDraft, dirty, save, accept } = useEntryDraft(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!entry || !draft) return null;
  const doSave = async () => {
    setBusy(true);
    setErr(null);
    try {
      const e = await save();
      toast('Saved as a draft — publish to update the site');
      return e;
    } catch (e) {
      const m = e instanceof ApiError ? e.message : 'Save failed';
      setErr(m);
      toast(m, 'error');
      throw e;
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          entry.canEdit && (
            <Btn onClick={() => doSave().catch(() => undefined)} loading={busy} disabled={!dirty}>
              <Save className="h-4 w-4" /> {dirty ? 'Save draft' : 'Saved'}
            </Btn>
          )
        }
      />
      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-4">
          <ErrorNote msg={err} />
          {children({ data: draft.data, set: (d) => setDraft((x) => (x ? { ...x, data: d } : x)), disabled: !entry.canEdit })}
        </div>
        <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
          <WorkflowPanel entry={entry} dirty={dirty} onChange={accept} singleton previewPath={previewPath} beforeAction={async () => (dirty && entry.canEdit ? doSave() : null)} />
          {extraAside}
          <VersionHistory entry={entry} onRestored={accept} />
        </aside>
      </div>
    </div>
  );
}

const move = <T,>(list: T[], i: number, d: number) => {
  const n = [...list];
  const [x] = n.splice(i, 1);
  n.splice(i + d, 0, x);
  return n;
};

// ================================================================== homepage

const SECTION_LINKS: Partial<Record<HomeSection['key'], [string, string]>> = {
  banners: ['/content/banner', 'Manage banners'],
  campaigns: ['/content/promotion', 'Manage promotions'],
  routes: ['/content/route', 'Manage routes'],
  destinations: ['/content/destination', 'Manage destinations'],
  inspiration: ['/content/article', 'Manage articles'],
  whyChoose: ['/content/feature', 'Manage features'],
};

function HeroSummary() {
  const [heroes, setHeroes] = useState<Entry[] | null>(null);
  useEffect(() => {
    get<{ entries: Entry[] }>('/entries?type=hero').then((r) => setHeroes(r.entries)).catch(() => setHeroes([]));
  }, []);
  const shown = heroes?.find((h) => h.liveState === 'live');
  return (
    <Panel title="Hero section" subtitle="Headline, images and call to action above the flight search." actions={<Link to="/content/hero/new"><Btn size="sm" variant="secondary"><Plus className="h-3.5 w-3.5" /> New hero</Btn></Link>} flush>
      {!heroes ? (
        <Loading rows={2} />
      ) : (
        <ul className="divide-y divide-line">
          {heroes.map((h) => (
            <li key={h.id}>
              <Link to={`/content/hero/${h.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-mist">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-ink">
                    {h.data.heading} <span className="text-marigold-600">{h.data.highlight}</span>
                  </p>
                  <p className="truncate text-xs text-ink-faint">{h.data.subheading}</p>
                </div>
                {shown?.id === h.id && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">Showing now</span>}
                <StatusBadge status={h.status} />
                <ChevronRight className="h-4 w-4 text-ink-faint" />
              </Link>
            </li>
          ))}
          {!heroes.length && <li className="px-4 py-6 text-center text-sm text-ink-faint">No hero yet — the site shows its default headline.</li>}
        </ul>
      )}
    </Panel>
  );
}

export function HomepagePage() {
  return (
    <SingletonEditor type="homepage" title="Homepage" subtitle="Choose which sections appear, in what order, and their headings. The flight search always stays at the top.">
      {({ data, set, disabled }) => {
        const sections: HomeSection[] = data.sections ?? [];
        const missing = HOME_SECTION_KEYS.filter((k) => !sections.some((s) => s.key === k));
        const upd = (i: number, p: Partial<HomeSection>) => set({ ...data, sections: sections.map((s, j) => (j === i ? { ...s, ...p } : s)) });
        return (
          <>
            <HeroSummary />
            <Panel title="Sections" subtitle="Top to bottom, below the hero and flight search.">
              <ol className="space-y-2">
                {sections.map((s, i) => (
                  <li key={s.key} className={cx('rounded-xl border p-3', s.enabled ? 'border-line bg-white' : 'border-dashed border-line-strong bg-cloud')}>
                    <div className="flex items-center gap-2">
                      <GripVertical className="h-4 w-4 text-ink-faint" />
                      <span className={cx('flex-1 font-bold', s.enabled ? 'text-ink' : 'text-ink-faint')}>{HOME_SECTION_LABELS[s.key]}</span>
                      {SECTION_LINKS[s.key] && (
                        <Link to={SECTION_LINKS[s.key]![0]} className="hidden items-center gap-1 text-xs font-semibold text-brand-700 hover:underline sm:inline-flex">
                          {SECTION_LINKS[s.key]![1]} <ArrowRight className="h-3 w-3" />
                        </Link>
                      )}
                      {!disabled && (
                        <>
                          <Btn size="sm" variant="ghost" onClick={() => upd(i, { enabled: !s.enabled })} aria-label={s.enabled ? 'Hide section' : 'Show section'} title={s.enabled ? 'Hide' : 'Show'}>
                            {s.enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                          </Btn>
                          <Btn size="sm" variant="ghost" disabled={i === 0} onClick={() => set({ ...data, sections: move(sections, i, -1) })} aria-label="Move up"><ArrowUp className="h-3.5 w-3.5" /></Btn>
                          <Btn size="sm" variant="ghost" disabled={i === sections.length - 1} onClick={() => set({ ...data, sections: move(sections, i, 1) })} aria-label="Move down"><ArrowDown className="h-3.5 w-3.5" /></Btn>
                        </>
                      )}
                    </div>
                    {s.enabled && s.key !== 'trust' && (
                      <div className="mt-3 grid gap-3 pl-6 sm:grid-cols-[1fr_2fr]">
                        <Input value={s.eyebrow ?? ''} onChange={(e) => upd(i, { eyebrow: e.target.value })} placeholder="Small label" disabled={disabled} aria-label={`${HOME_SECTION_LABELS[s.key]} label`} />
                        <Input value={s.title ?? ''} onChange={(e) => upd(i, { title: e.target.value })} placeholder="Heading" disabled={disabled} aria-label={`${HOME_SECTION_LABELS[s.key]} heading`} />
                        {(s.key === 'routes' || s.key === 'destinations' || s.key === 'inspiration') && (
                          <Input className="sm:col-span-2" value={s.subtitle ?? ''} onChange={(e) => upd(i, { subtitle: e.target.value })} placeholder="Optional sub-heading" disabled={disabled} aria-label={`${HOME_SECTION_LABELS[s.key]} sub-heading`} />
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
              {!disabled && missing.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {missing.map((k) => (
                    <Btn key={k} size="sm" variant="secondary" onClick={() => set({ ...data, sections: [...sections, { key: k, enabled: true }] })}>
                      <Plus className="h-3.5 w-3.5" /> {HOME_SECTION_LABELS[k]}
                    </Btn>
                  ))}
                </div>
              )}
            </Panel>
            <Panel title="“Why choose eYatra” intro">
              <TextField label="Paragraph under the heading" value={data.whyChooseBody} onChange={(v) => set({ ...data, whyChooseBody: v })} max={400} multiline disabled={disabled} />
            </Panel>
            <Panel title="Homepage SEO">
              <SeoFields value={data.seo} onChange={(v) => set({ ...data, seo: v })} fallbackTitle="eYatra — Flights across Nepal" path="/" disabled={disabled} />
            </Panel>
          </>
        );
      }}
    </SingletonEditor>
  );
}

// ================================================================== navigation

const newId = () => Math.random().toString(36).slice(2, 10);

function NavRow({ item, onChange, onRemove, onUp, onDown, pages, depth, disabled, onAddChild }: { item: NavItem; onChange: (i: NavItem) => void; onRemove: () => void; onUp?: () => void; onDown?: () => void; pages: Entry[]; depth: number; disabled: boolean; onAddChild?: () => void }) {
  const problem =
    item.kind === 'external' ? (!/^https:\/\//.test(item.href) ? 'External links must start with https://' : null) : /^\/(api|admin|cms|checkout|booking|ticket|pay|login|register|forgot-password)(\/|$)/.test(item.href) ? 'Operational and sign-in routes can’t be added to the menu' : !item.href.startsWith('/') ? 'Choose a destination' : null;
  return (
    <div className={cx('rounded-xl border bg-white p-3', item.enabled ? 'border-line' : 'border-dashed border-line-strong opacity-70', depth > 0 && 'ml-8')}>
      <div className="flex flex-wrap items-start gap-2">
        {depth > 0 && <CornerDownRight className="mt-2.5 h-4 w-4 text-ink-faint" />}
        <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_140px_1.4fr]">
          <Input value={item.label} onChange={(e) => onChange({ ...item, label: e.target.value })} placeholder="Menu label" disabled={disabled} aria-label="Menu label" />
          <Select value={item.kind} onChange={(e) => onChange({ ...item, kind: e.target.value as NavItem['kind'], href: e.target.value === 'external' ? 'https://' : '/' })} disabled={disabled} aria-label="Link type">
            <option value="internal">Site section</option>
            <option value="page">CMS page</option>
            <option value="external">External link</option>
          </Select>
          {item.kind === 'internal' ? (
            <Select value={item.href} onChange={(e) => onChange({ ...item, href: e.target.value })} disabled={disabled} aria-label="Destination">
              {!NAV_INTERNAL_ROUTES.some((r) => r.href === item.href) && <option value={item.href}>{item.href}</option>}
              {NAV_INTERNAL_ROUTES.map((r) => (
                <option key={r.href} value={r.href}>{r.label} ({r.href})</option>
              ))}
            </Select>
          ) : item.kind === 'page' ? (
            <Select value={item.href} onChange={(e) => onChange({ ...item, href: e.target.value })} disabled={disabled} aria-label="Page">
              <option value="/">Choose a page…</option>
              {pages.map((p) => (
                <option key={p.id} value={`/${p.slug}`}>{p.title} (/{p.slug}){p.liveState !== 'live' ? ' — not live' : ''}</option>
              ))}
            </Select>
          ) : (
            <Input value={item.href} onChange={(e) => onChange({ ...item, href: e.target.value })} placeholder="https://…" disabled={disabled} aria-label="External URL" />
          )}
        </div>
        {!disabled && (
          <div className="flex items-center">
            <Btn size="sm" variant="ghost" onClick={() => onChange({ ...item, enabled: !item.enabled })} aria-label={item.enabled ? 'Disable' : 'Enable'} title={item.enabled ? 'Disable' : 'Enable'}>
              {item.enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            </Btn>
            <Btn size="sm" variant="ghost" disabled={!onUp} onClick={onUp} aria-label="Move up"><ArrowUp className="h-3.5 w-3.5" /></Btn>
            <Btn size="sm" variant="ghost" disabled={!onDown} onClick={onDown} aria-label="Move down"><ArrowDown className="h-3.5 w-3.5" /></Btn>
            {onAddChild && <Btn size="sm" variant="ghost" onClick={onAddChild} aria-label="Add sub-item" title="Add sub-item"><Plus className="h-3.5 w-3.5" /></Btn>}
            <Btn size="sm" variant="ghost" onClick={onRemove} aria-label="Remove"><Trash2 className="h-3.5 w-3.5 text-rhodo-600" /></Btn>
          </div>
        )}
      </div>
      {problem && <p className="mt-1.5 text-xs font-semibold text-rhodo-600">{problem}</p>}
      {item.kind === 'external' && (
        <label className="mt-2 flex items-center gap-2 text-xs text-ink-soft">
          <input type="checkbox" checked={!!item.newTab} onChange={(e) => onChange({ ...item, newTab: e.target.checked })} disabled={disabled} /> Open in a new tab
        </label>
      )}
    </div>
  );
}

export function NavigationPage() {
  const [pages, setPages] = useState<Entry[]>([]);
  useEffect(() => {
    get<{ entries: Entry[] }>('/entries?type=page').then((r) => setPages(r.entries.filter((p) => p.status !== 'ARCHIVED'))).catch(() => undefined);
  }, []);
  return (
    <SingletonEditor type="navigation" title="Navigation" subtitle="The main menu in the site header. Log in, Register and the account menu are fixed and can’t be changed here.">
      {({ data, set, disabled }) => {
        const items: NavItem[] = data.items ?? [];
        const setItems = (n: NavItem[]) => set({ ...data, items: n });
        return (
          <Panel title="Menu items" subtitle="One level of sub-items is supported (shown as a dropdown).">
            <div className="space-y-2">
              {items.map((it, i) => (
                <div key={it.id} className="space-y-2">
                  <NavRow
                    item={it}
                    depth={0}
                    pages={pages}
                    disabled={disabled}
                    onChange={(n) => setItems(items.map((x, j) => (j === i ? n : x)))}
                    onRemove={() => setItems(items.filter((_, j) => j !== i))}
                    onUp={i > 0 ? () => setItems(move(items, i, -1)) : undefined}
                    onDown={i < items.length - 1 ? () => setItems(move(items, i, 1)) : undefined}
                    onAddChild={() => setItems(items.map((x, j) => (j === i ? { ...x, children: [...(x.children ?? []), { id: newId(), label: 'New link', kind: 'internal', href: '/help', enabled: true, children: [] }] } : x)))}
                  />
                  {(it.children ?? []).map((c, k) => {
                    const kids = it.children ?? [];
                    const setKids = (n: NavItem[]) => setItems(items.map((x, j) => (j === i ? { ...x, children: n } : x)));
                    return (
                      <NavRow
                        key={c.id}
                        item={c}
                        depth={1}
                        pages={pages}
                        disabled={disabled}
                        onChange={(n) => setKids(kids.map((x, j) => (j === k ? n : x)))}
                        onRemove={() => setKids(kids.filter((_, j) => j !== k))}
                        onUp={k > 0 ? () => setKids(move(kids, k, -1)) : undefined}
                        onDown={k < kids.length - 1 ? () => setKids(move(kids, k, 1)) : undefined}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
            {!disabled && (
              <Btn variant="secondary" className="mt-3" onClick={() => setItems([...items, { id: newId(), label: 'New item', kind: 'internal', href: '/help', enabled: true, children: [] }])} disabled={items.length >= 12}>
                <Plus className="h-4 w-4" /> Add menu item
              </Btn>
            )}
          </Panel>
        );
      }}
    </SingletonEditor>
  );
}

// ================================================================== footer

function LinksEditor({ links, onChange, disabled }: { links: { label: string; href: string }[]; onChange: (l: { label: string; href: string }[]) => void; disabled: boolean }) {
  return (
    <div className="space-y-2">
      {links.map((l, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input value={l.label} onChange={(e) => onChange(links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} placeholder="Label" disabled={disabled} aria-label="Link label" />
          <Input value={l.href} onChange={(e) => onChange(links.map((x, j) => (j === i ? { ...x, href: e.target.value } : x)))} placeholder="/about-us or https://…" list="footer-links" disabled={disabled} aria-label="Link destination" />
          {!disabled && (
            <>
              <Btn size="sm" variant="ghost" disabled={i === 0} onClick={() => onChange(move(links, i, -1))} aria-label="Move up"><ArrowUp className="h-3.5 w-3.5" /></Btn>
              <Btn size="sm" variant="ghost" onClick={() => onChange(links.filter((_, j) => j !== i))} aria-label="Remove link"><Trash2 className="h-3.5 w-3.5 text-rhodo-600" /></Btn>
            </>
          )}
        </div>
      ))}
      {!disabled && (
        <Btn size="sm" variant="secondary" onClick={() => onChange([...links, { label: '', href: '/' }])}>
          <Plus className="h-3.5 w-3.5" /> Add link
        </Btn>
      )}
    </div>
  );
}

export function FooterPage() {
  return (
    <SingletonEditor type="footer" title="Footer" subtitle="Company details, contact information and links at the bottom of every page. Contact details also appear in the header and help centre.">
      {({ data, set, disabled }) => {
        const f = data as FooterData;
        const up = (p: Partial<FooterData>) => set({ ...f, ...p });
        const c = f.contact ?? {};
        return (
          <>
            <datalist id="footer-links">
              {NAV_INTERNAL_ROUTES.map((r) => <option key={r.href} value={r.href}>{r.label}</option>)}
              {['/about-us', '/contact-us', '/faqs', '/terms-and-conditions', '/privacy-policy', '/cancellation-policy', '/refund-policy'].map((h) => <option key={h} value={h} />)}
            </datalist>
            <Panel title="Company">
              <div className="space-y-4">
                <TextField label="Footer description" value={f.description} onChange={(v) => up({ description: v })} max={400} multiline disabled={disabled} />
                <div className="grid gap-4 sm:grid-cols-3">
                  <TextField label="Company name" value={f.companyName} onChange={(v) => up({ companyName: v })} disabled={disabled} />
                  <TextField label="Address" value={f.address} onChange={(v) => up({ address: v })} disabled={disabled} />
                  <TextField label="Registration / PAN" value={f.registration} onChange={(v) => up({ registration: v })} disabled={disabled} />
                </div>
              </div>
            </Panel>
            <Panel title="Contact information">
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField label="Phone (as shown)" value={c.phoneDisplay} onChange={(v) => up({ contact: { ...c, phoneDisplay: v } })} placeholder="01-5970000" disabled={disabled} />
                <Field label="Phone (for tap-to-call)" hint="International format, e.g. tel:+97715970000">
                  <Input value={c.phoneHref ?? ''} onChange={(e) => up({ contact: { ...c, phoneHref: e.target.value } })} placeholder="tel:+977…" disabled={disabled} />
                </Field>
                <TextField label="Mobile" value={c.mobileDisplay} onChange={(v) => up({ contact: { ...c, mobileDisplay: v } })} disabled={disabled} />
                <TextField label="Support email" value={c.email} onChange={(v) => up({ contact: { ...c, email: v } })} disabled={disabled} />
                <TextField label="Support hours" value={c.hours} onChange={(v) => up({ contact: { ...c, hours: v } })} placeholder="24/7" disabled={disabled} />
              </div>
            </Panel>
            <Panel title="Link columns" actions={!disabled && (f.columns ?? []).length < 5 && <Btn size="sm" variant="secondary" onClick={() => up({ columns: [...(f.columns ?? []), { title: 'New column', links: [] }] })}><Plus className="h-3.5 w-3.5" /> Column</Btn>}>
              <div className="grid gap-4 lg:grid-cols-2">
                {(f.columns ?? []).map((col, i) => (
                  <div key={i} className="rounded-xl border border-line p-3">
                    <div className="mb-3 flex items-center gap-2">
                      <Input value={col.title} onChange={(e) => up({ columns: f.columns.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} className="font-bold" disabled={disabled} aria-label="Column title" />
                      {!disabled && <Btn size="sm" variant="ghost" onClick={() => up({ columns: f.columns.filter((_, j) => j !== i) })} aria-label="Remove column"><Trash2 className="h-3.5 w-3.5 text-rhodo-600" /></Btn>}
                    </div>
                    <LinksEditor links={col.links} onChange={(l) => up({ columns: f.columns.map((x, j) => (j === i ? { ...x, links: l } : x)) })} disabled={disabled} />
                  </div>
                ))}
              </div>
            </Panel>
            <Panel title="Legal links" subtitle="Shown in the bottom bar.">
              <LinksEditor links={f.legalLinks ?? []} onChange={(l) => up({ legalLinks: l })} disabled={disabled} />
            </Panel>
            <Panel title="Social media">
              <div className="space-y-2">
                {(f.social ?? []).map((s, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <Select value={s.platform} onChange={(e) => up({ social: f.social.map((x, j) => (j === i ? { ...x, platform: e.target.value } : x)) })} className="max-w-[160px]" disabled={disabled} aria-label="Platform">
                      {['facebook', 'instagram', 'x', 'youtube', 'tiktok', 'linkedin'].map((p) => <option key={p} value={p}>{p}</option>)}
                    </Select>
                    <Input value={s.url} onChange={(e) => up({ social: f.social.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} placeholder="https://…" disabled={disabled} aria-label="Profile URL" />
                    {!disabled && <Btn size="sm" variant="ghost" onClick={() => up({ social: f.social.filter((_, j) => j !== i) })} aria-label="Remove"><Trash2 className="h-3.5 w-3.5 text-rhodo-600" /></Btn>}
                  </div>
                ))}
                {!disabled && <Btn size="sm" variant="secondary" onClick={() => up({ social: [...(f.social ?? []), { platform: 'facebook', url: 'https://' }] })}><Plus className="h-3.5 w-3.5" /> Add profile</Btn>}
              </div>
            </Panel>
            <Panel title="Payment methods" subtitle="Only list methods the site actually accepts. Without a logo the name is shown as a badge.">
              <div className="grid gap-3 sm:grid-cols-3">
                {(f.paymentMethods ?? []).map((m, i) => (
                  <div key={i} className="space-y-2 rounded-xl border border-line p-3">
                    <div className="flex items-center gap-2">
                      <Input value={m.name} onChange={(e) => up({ paymentMethods: f.paymentMethods.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} disabled={disabled} aria-label="Payment method name" />
                      {!disabled && <Btn size="sm" variant="ghost" onClick={() => up({ paymentMethods: f.paymentMethods.filter((_, j) => j !== i) })} aria-label="Remove"><Trash2 className="h-3.5 w-3.5 text-rhodo-600" /></Btn>}
                    </div>
                    <ImageField label="Logo" value={m.imageId} onChange={(v) => up({ paymentMethods: f.paymentMethods.map((x, j) => (j === i ? { ...x, imageId: v } : x)) })} folder="logos" aspect="aspect-[3/1]" disabled={disabled} />
                  </div>
                ))}
              </div>
              {!disabled && <Btn size="sm" variant="secondary" className="mt-3" onClick={() => up({ paymentMethods: [...(f.paymentMethods ?? []), { name: '', imageId: null }] })}><Plus className="h-3.5 w-3.5" /> Add method</Btn>}
            </Panel>
            <Panel title="Copyright">
              <TextField label="Copyright text" value={f.copyright} onChange={(v) => up({ copyright: v })} hint="Use {year} for the current year." disabled={disabled} />
            </Panel>
          </>
        );
      }}
    </SingletonEditor>
  );
}

