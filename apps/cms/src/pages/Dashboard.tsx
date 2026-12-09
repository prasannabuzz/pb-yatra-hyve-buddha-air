import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarClock, FilePlus2, FileText, GalleryHorizontalEnd, ImagePlus, Inbox, Map, Megaphone, Newspaper, Send } from 'lucide-react';
import { CMS_TYPE_LABELS, type CmsType } from '@eyatra/shared';
import { ago, dt, get, type Entry } from '../api';
import { useCms } from '../context';
import { LIST_PATH } from './EntryEditor';
import { EmptyNote, ErrorNote, LiveBadge, Loading, PageHeader, Panel, StatCard, StatusBadge } from '../components/ui';

interface Dash {
  totals: { publishedPages: number; draftPages: number; activeBanners: number; publishedDestinations: number; activePromotions: number; publishedArticles: number; inReview: number; scheduled: number; media: number };
  byStatus: Record<string, number>;
  recent: Entry[];
  awaitingReview: Entry[];
  scheduled: (Entry & { at: string | null; kind: 'publish' | 'starts' })[];
  activity: Activity[];
}
export interface Activity {
  id: string;
  action: string;
  actorName: string | null;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, any>;
  createdAt: string;
}

const editPath = (e: Pick<Entry, 'type' | 'id'>) => (e.type === 'homepage' ? '/homepage' : e.type === 'navigation' ? '/navigation' : e.type === 'footer' ? '/footer' : `/content/${e.type}/${e.id}`);

const VERB: Record<string, string> = {
  'entry.create': 'created',
  'entry.save': 'edited',
  'entry.submit': 'submitted for review',
  'entry.approve': 'approved',
  'entry.reject': 'sent back',
  'entry.publish': 'published',
  'entry.schedule': 'scheduled',
  'entry.unpublish': 'unpublished',
  'entry.archive': 'archived',
  'entry.restore': 'restored',
  'entry.delete': 'deleted',
  'entry.reorder': 'reordered',
  'media.upload': 'uploaded image',
  'media.update': 'updated image details',
  'media.replace': 'replaced image',
  'media.delete': 'deleted image',
  login: 'signed in',
  login_failed: 'failed sign-in',
  'user.create': 'added a CMS user',
  'user.update': 'updated a CMS user',
  'permissions.update': 'changed role permissions',
  'settings.update': 'changed CMS settings',
  'preview.start': 'opened a preview',
  password_change: 'changed their password',
};

export function ActivityLine({ a }: { a: Activity }) {
  const t = a.metadata.contentType as CmsType | undefined;
  const what = a.metadata.title ?? a.metadata.name ?? (a.action === 'entry.reorder' && a.entityId ? CMS_TYPE_LABELS[a.entityId as CmsType]?.many : null);
  const link = a.entityType === 'cms_entry' && t && a.action !== 'entry.delete' ? editPath({ type: t, id: a.entityId! }) : null;
  return (
    <span className="text-sm text-ink-soft">
      <b className="text-ink">{a.actorName ?? 'System'}</b> {VERB[a.action] ?? a.action}
      {t && a.action !== 'entry.reorder' && <> {CMS_TYPE_LABELS[t]?.one.toLowerCase()}</>}{' '}
      {what && (link ? <Link to={link} className="font-semibold text-brand-700 hover:underline">“{what}”</Link> : <b className="text-ink">“{what}”</b>)}
      {a.metadata.scheduled && ' (on schedule)'}
    </span>
  );
}

export function DashboardPage() {
  const { user, area, canType, cap } = useCms();
  const navigate = useNavigate();
  const [d, setD] = useState<Dash | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    get<Dash>('/dashboard').then(setD).catch((e) => setErr(e.message));
  }, []);
  const quick: { to: string; label: string; Icon: typeof FileText; ok: boolean }[] = [
    { to: '/content/page/new', label: 'Create page', Icon: FilePlus2, ok: canType('page') },
    { to: '/content/banner/new', label: 'Add homepage banner', Icon: GalleryHorizontalEnd, ok: canType('banner') },
    { to: '/content/destination/new', label: 'Add destination', Icon: Map, ok: canType('destination') },
    { to: '/content/promotion/new', label: 'Create promotion', Icon: Megaphone, ok: canType('promotion') },
    { to: '/content/article/new', label: 'Write article', Icon: Newspaper, ok: canType('article') },
    { to: '/media?upload=1', label: 'Upload media', Icon: ImagePlus, ok: cap('media') },
  ];
  return (
    <div className="space-y-5">
      <PageHeader title={`Namaste, ${user.fullName.split(' ')[0]}`} subtitle="What’s live on eYatra, what’s waiting, and what changed recently." />
      <ErrorNote msg={err} />
      <div className="flex flex-wrap gap-2">
        {quick
          .filter((q) => q.ok)
          .map(({ to, label, Icon }) => (
            <Link key={to} to={to} className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-3.5 py-2 text-sm font-semibold text-ink shadow-[0_1px_2px_rgba(16,24,40,0.04)] hover:border-brand-300 hover:text-brand-700">
              <Icon className="h-4 w-4 text-brand-600" /> {label}
            </Link>
          ))}
      </div>
      {!d ? (
        <Loading rows={6} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Published pages" value={d.totals.publishedPages} hint={`${d.totals.draftPages} in draft or review`} icon={<FileText className="h-4 w-4" />} to={area('pages') ? '/content/page' : undefined} />
            <StatCard label="Active homepage banners" value={d.totals.activeBanners} icon={<GalleryHorizontalEnd className="h-4 w-4" />} tone="info" to={area('banners') ? '/content/banner' : undefined} />
            <StatCard label="Published destinations" value={d.totals.publishedDestinations} icon={<Map className="h-4 w-4" />} tone="success" to={area('destinations') ? '/content/destination' : undefined} />
            <StatCard label="Active promotions" value={d.totals.activePromotions} icon={<Megaphone className="h-4 w-4" />} tone="warning" to={area('promotions') ? '/content/promotion' : undefined} />
          </div>
          <div className="grid gap-5 xl:grid-cols-3">
            <Panel title={<span className="flex items-center gap-1.5"><Send className="h-4 w-4 text-sky-600" /> Waiting for review ({d.totals.inReview})</span>} flush>
              {d.awaitingReview.length ? (
                <ul className="divide-y divide-line">
                  {d.awaitingReview.map((e) => (
                    <li key={e.id}>
                      <button onClick={() => navigate(editPath(e))} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-mist">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-ink">{e.title}</span>
                          <span className="text-xs text-ink-faint">{CMS_TYPE_LABELS[e.type].one} · {e.updatedByName ?? '—'} · {ago(e.updatedAt)}</span>
                        </span>
                        <StatusBadge status={e.status} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyNote>Nothing waiting for review.</EmptyNote>
              )}
            </Panel>
            <Panel title={<span className="flex items-center gap-1.5"><CalendarClock className="h-4 w-4 text-marigold-600" /> Scheduled ({d.scheduled.length})</span>} flush>
              {d.scheduled.length ? (
                <ul className="divide-y divide-line">
                  {d.scheduled.map((e) => (
                    <li key={e.id}>
                      <button onClick={() => navigate(editPath(e))} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-mist">
                        <span className="flex w-14 shrink-0 flex-col items-center rounded-lg bg-marigold-50 py-1 text-marigold-700">
                          <span className="text-[10px] font-bold uppercase">{e.at ? new Date(e.at).toLocaleString('en-GB', { month: 'short' }) : ''}</span>
                          <span className="text-lg font-extrabold leading-none">{e.at ? new Date(e.at).getDate() : ''}</span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-ink">{e.title}</span>
                          <span className="text-xs text-ink-faint">{e.kind === 'publish' ? 'Publishes' : 'Starts showing'} {dt(e.at)}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyNote>No scheduled publications.</EmptyNote>
              )}
            </Panel>
            <Panel title="Content by status">
              <ul className="space-y-2">
                {Object.entries(d.byStatus).map(([s, n]) => {
                  const total = Object.values(d.byStatus).reduce((a, b) => a + b, 0) || 1;
                  return (
                    <li key={s} className="flex items-center gap-3">
                      <span className="w-28"><StatusBadge status={s} /></span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-mist">
                        <span className="block h-full rounded-full bg-brand-500" style={{ width: `${(n / total) * 100}%` }} />
                      </span>
                      <span className="w-8 text-right text-sm font-bold tabular text-ink">{n}</span>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-4 text-xs text-ink-faint">{d.totals.publishedArticles} articles live · {d.totals.media} images in the library</p>
            </Panel>
          </div>
          <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
            <Panel title="Recently updated" flush>
              <ul className="divide-y divide-line">
                {d.recent.map((e) => (
                  <li key={e.id}>
                    <button onClick={() => navigate(editPath(e))} className="flex w-full flex-wrap items-center gap-3 px-4 py-2.5 text-left hover:bg-mist">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-ink">{e.title}</span>
                        <span className="text-xs text-ink-faint">{CMS_TYPE_LABELS[e.type].one} · {e.updatedByName ?? 'System'} · {ago(e.updatedAt)}</span>
                      </span>
                      <StatusBadge status={e.status} />
                      <LiveBadge state={e.liveState} changes={e.hasUnpublishedChanges} />
                    </button>
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel title="Recent CMS activity" actions={cap('activity') && <Link to="/activity" className="text-xs font-semibold text-brand-700 hover:underline">View all</Link>} flush>
              {d.activity.length ? (
                <ul className="divide-y divide-line">
                  {d.activity.map((a) => (
                    <li key={a.id} className="px-4 py-2.5">
                      <ActivityLine a={a} />
                      <p className="text-xs text-ink-faint">{ago(a.createdAt)}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyNote><Inbox className="h-5 w-5" /> No activity yet.</EmptyNote>
              )}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}

export { editPath, LIST_PATH };
