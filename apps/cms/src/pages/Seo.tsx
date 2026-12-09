import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ExternalLink, AlertTriangle } from 'lucide-react';
import { CMS_TYPE_LABELS, type SeoFields as Seo } from '@eyatra/shared';
import { ApiError, get, patch, type Entry } from '../api';
import { useCms } from '../context';
import { SeoFields } from '../components/fields';
import { Btn, DataTable, Drawer, ErrorNote, Field, Input, LiveBadge, Loading, Notice, PageHeader, Panel, SearchBox, SelectSm, Tag, type Column } from '../components/ui';

type Item = Entry & { seo: Seo; issues: string[]; canEditSeo: boolean };
const pathOf = (e: Entry, slug = e.slug) => (e.type === 'homepage' ? '/' : e.type === 'article' ? `/inspiration/${slug}` : `/${slug}`);

export function SeoPage() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('');
  const [sel, setSel] = useState<Item | null>(null);
  const [siteUrl, setSiteUrl] = useState('');
  const load = useCallback(() => {
    get<{ items: Item[] }>('/seo').then((r) => setItems(r.items)).catch((e) => setErr(e.message));
  }, []);
  useEffect(() => {
    load();
    get('/settings').then((r) => setSiteUrl(r.settings.customerSiteUrl)).catch(() => undefined);
  }, [load]);
  const rows = useMemo(() => (items ?? []).filter((i) => (!filter || (filter === 'issues' ? i.issues.length : i.type === filter)) && (!q || `${i.title} ${i.slug}`.toLowerCase().includes(q.toLowerCase()))), [items, q, filter]);
  const ok = (items ?? []).filter((i) => !i.issues.length).length;
  const columns: Column<Item>[] = [
    { key: 'title', label: 'Content', render: (i) => <span><span className="block font-semibold text-ink">{i.title}</span><span className="font-mono text-[11px] text-ink-faint">{pathOf(i)}</span></span>, sort: (i) => i.title },
    { key: 'type', label: 'Type', render: (i) => <Tag>{CMS_TYPE_LABELS[i.type].one}</Tag> },
    { key: 'seo', label: 'SEO title', render: (i) => <span className="block max-w-[260px] truncate text-xs text-ink-soft">{i.seo.title || <i className="text-ink-faint">—</i>}</span> },
    { key: 'issues', label: 'Checks', render: (i) => (i.issues.length ? <span className="flex flex-wrap gap-1">{i.issues.map((x) => <Tag key={x} tone="warning">{x}</Tag>)}</span> : <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" /> Good</span>), sort: (i) => i.issues.length },
    { key: 'live', label: 'On site', render: (i) => <LiveBadge state={i.liveState} changes={i.hasUnpublishedChanges} /> },
  ];
  return (
    <div className="space-y-5">
      <PageHeader
        title="SEO management"
        subtitle="Titles, descriptions and sharing images for every page and article. Changes are saved as drafts and go live when published."
        actions={siteUrl && <a href="/api/cms/sitemap.xml" target="_blank" rel="noreferrer"><Btn variant="secondary"><ExternalLink className="h-4 w-4" /> View sitemap.xml</Btn></a>}
      />
      <ErrorNote msg={err} />
      {items && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Panel><p className="text-xs font-semibold text-ink-soft">Pages & articles</p><p className="text-2xl font-extrabold text-ink">{items.length}</p></Panel>
          <Panel><p className="text-xs font-semibold text-ink-soft">All checks passing</p><p className="text-2xl font-extrabold text-emerald-700">{ok}</p></Panel>
          <Panel><p className="text-xs font-semibold text-ink-soft">Need attention</p><p className="flex items-center gap-2 text-2xl font-extrabold text-marigold-700"><AlertTriangle className="h-5 w-5" /> {items.length - ok}</p></Panel>
        </div>
      )}
      <Notice>The sitemap at <b>/sitemap.xml</b> is generated automatically from published pages and articles that are allowed in search engines.</Notice>
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <SearchBox value={q} onChange={setQ} placeholder="Search titles and URLs" />
          <SelectSm label="Filter" value={filter} onChange={setFilter}>
            <option value="">Everything</option>
            <option value="issues">Needs attention</option>
            <option value="page">Pages</option>
            <option value="article">Articles</option>
            <option value="homepage">Homepage</option>
          </SelectSm>
        </div>
        {!items ? <Loading /> : <DataTable rows={rows} rowKey={(i) => i.id} columns={columns} onRowClick={setSel} cardTitle={(i) => i.title} />}
      </Panel>
      {sel && <SeoDrawer item={sel} onClose={() => setSel(null)} onSaved={() => (setSel(null), load())} />}
    </div>
  );
}

function SeoDrawer({ item, onClose, onSaved }: { item: Item; onClose: () => void; onSaved: () => void }) {
  const { toast } = useCms();
  const [seo, setSeo] = useState<Seo>(item.seo);
  const [slug, setSlug] = useState(item.slug ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const editPath = item.type === 'homepage' ? '/homepage' : `/content/${item.type}/${item.id}`;
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      await patch(`/seo/${item.id}`, { seo, ...(item.type !== 'homepage' ? { slug } : {}), version: item.version });
      toast('SEO saved as a draft — publish the item to apply it');
      onSaved();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Drawer
      open
      onClose={onClose}
      title={item.title}
      footer={
        <div className="flex justify-between gap-2">
          <Link to={editPath}><Btn variant="secondary">Open full editor</Btn></Link>
          {item.canEditSeo && <Btn onClick={save} loading={busy}>Save SEO</Btn>}
        </div>
      }
    >
      <div className="space-y-4">
        <ErrorNote msg={err} />
        {item.type !== 'homepage' && (
          <Field label="URL slug" hint="Changing the URL of live content breaks existing links and search rankings.">
            <div className="flex items-center rounded-lg border border-line-strong bg-cloud pl-3 text-sm text-ink-faint">
              {item.type === 'article' ? '/inspiration/' : '/'}
              <Input value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))} className="border-0 bg-transparent px-1 focus:ring-0" disabled={!item.canEditSeo} />
            </div>
          </Field>
        )}
        <SeoFields value={seo} onChange={setSeo} fallbackTitle={item.title} fallbackDescription={item.data.excerpt} path={pathOf(item, slug)} disabled={!item.canEditSeo} />
      </div>
    </Drawer>
  );
}
