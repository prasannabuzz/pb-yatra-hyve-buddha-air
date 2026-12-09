import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExternalLink, Loader2, Monitor, RefreshCw, Smartphone, Tablet } from 'lucide-react';
import { CMS_TYPE_LABELS } from '@eyatra/shared';
import { ApiError, get, previewUrl, type Entry } from '../api';
import { editPath } from './Dashboard';
import { Btn, ErrorNote, LiveBadge, Loading, Notice, PageHeader, Panel, Select, StatusBadge, cx } from '../components/ui';

const DEVICES = {
  desktop: { w: 1280, h: 800, label: 'Desktop', Icon: Monitor },
  tablet: { w: 820, h: 1080, label: 'Tablet', Icon: Tablet },
  mobile: { w: 390, h: 844, label: 'Mobile', Icon: Smartphone },
} as const;

const PATHS: [string, string][] = [
  ['/', 'Homepage'],
  ['/inspiration', 'Travel inspiration'],
  ['/help', 'Help centre'],
  ['/about-us', 'About us'],
  ['/contact-us', 'Contact us'],
  ['/faqs', 'FAQs'],
  ['/terms-and-conditions', 'Terms & conditions'],
  ['/privacy-policy', 'Privacy policy'],
  ['/cancellation-policy', 'Cancellation policy'],
  ['/refund-policy', 'Refund policy'],
];

/** The real customer site, framed at device widths, showing drafts via a signed preview session. */
export function PreviewPage() {
  const [params, setParams] = useSearchParams();
  const path = params.get('path') || '/';
  const [device, setDevice] = useState<keyof typeof DEVICES>('desktop');
  const [src, setSrc] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const [box, setBox] = useState(1000);
  useEffect(() => {
    setSrc(null);
    setErr(null);
    previewUrl(path)
      .then(setSrc)
      .catch((e) => setErr(e instanceof ApiError ? e.message : 'Preview unavailable'));
  }, [path, n]);
  useEffect(() => {
    const on = () => setBox(Math.max(320, window.innerWidth - (window.innerWidth >= 1024 ? 340 : 60)));
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const d = DEVICES[device];
  const scale = Math.min(1, box / d.w);
  return (
    <div>
      <PageHeader
        title="Preview"
        subtitle="The real customer site with your unpublished drafts. Only you see this — visitors still get the published site."
        actions={
          <>
            <Select value={PATHS.some(([p]) => p === path) ? path : ''} onChange={(e) => e.target.value && setParams({ path: e.target.value })} className="w-52" aria-label="Page to preview">
              {!PATHS.some(([p]) => p === path) && <option value="">{path}</option>}
              {PATHS.map(([p, l]) => <option key={p} value={p}>{l}</option>)}
            </Select>
            <div className="flex rounded-lg bg-white p-0.5 ring-1 ring-line-strong" role="group" aria-label="Device">
              {(Object.keys(DEVICES) as (keyof typeof DEVICES)[]).map((k) => {
                const { Icon, label } = DEVICES[k];
                return (
                  <button key={k} onClick={() => setDevice(k)} aria-pressed={device === k} className={cx('flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold', device === k ? 'bg-brand-700 text-white' : 'text-ink-soft hover:text-ink')}>
                    <Icon className="h-3.5 w-3.5" /> {label}
                  </button>
                );
              })}
            </div>
            <Btn variant="secondary" onClick={() => setN((x) => x + 1)} aria-label="Reload preview"><RefreshCw className="h-4 w-4" /></Btn>
            {src && <a href={src} target="_blank" rel="noreferrer"><Btn variant="secondary"><ExternalLink className="h-4 w-4" /> New tab</Btn></a>}
          </>
        }
      />
      <ErrorNote msg={err} />
      <div className="flex justify-center overflow-hidden rounded-2xl bg-ink/5 p-4 ring-1 ring-line" style={{ height: d.h * scale + 32 }}>
        {!src ? (
          <div className="flex items-center"><Loader2 className="h-6 w-6 animate-spin text-ink-faint" /></div>
        ) : (
          <div style={{ width: d.w * scale, height: d.h * scale }} className={cx('overflow-hidden bg-white shadow-2xl', device === 'desktop' ? 'rounded-lg' : 'rounded-[28px] ring-8 ring-ink')}>
            <iframe key={src} src={src} title={`Preview of ${path}`} style={{ width: d.w, height: d.h, transform: `scale(${scale})`, transformOrigin: '0 0', border: 0 }} />
          </div>
        )}
      </div>
      <p className="mt-2 text-center text-xs text-ink-faint">{d.w} × {d.h} px{scale < 1 ? ` · shown at ${Math.round(scale * 100)}%` : ''} · preview links expire after 30 minutes</p>
    </div>
  );
}

/** Global content search (top bar). */
export function SearchPage() {
  const [params] = useSearchParams();
  const q = params.get('q') ?? '';
  const [rows, setRows] = useState<Entry[] | null>(null);
  useEffect(() => {
    setRows(null);
    get<{ entries: Entry[] }>(`/entries?q=${encodeURIComponent(q)}`).then((r) => setRows(r.entries)).catch(() => setRows([]));
  }, [q]);
  const grouped = useMemo(() => {
    const g = new Map<string, Entry[]>();
    (rows ?? []).forEach((e) => g.set(e.type, [...(g.get(e.type) ?? []), e]));
    return [...g.entries()];
  }, [rows]);
  return (
    <div>
      <PageHeader title={`Search: “${q}”`} subtitle={rows ? `${rows.length} result${rows.length === 1 ? '' : 's'}` : undefined} />
      {!rows ? <Loading /> : !rows.length ? <Notice>No content matches “{q}”.</Notice> : (
        <div className="space-y-4">
          {grouped.map(([t, list]) => (
            <Panel key={t} title={CMS_TYPE_LABELS[t as keyof typeof CMS_TYPE_LABELS].many} flush>
              <ul className="divide-y divide-line">
                {list.map((e) => (
                  <li key={e.id}>
                    <Link to={editPath(e)} className="flex flex-wrap items-center gap-3 px-4 py-2.5 hover:bg-mist">
                      <span className="flex-1 font-semibold text-ink">{e.title}</span>
                      <StatusBadge status={e.status} />
                      <LiveBadge state={e.liveState} changes={e.hasUnpublishedChanges} />
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}
