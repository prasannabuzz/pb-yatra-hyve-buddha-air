import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Copy, Loader2, RefreshCw, Trash2, Upload } from 'lucide-react';
import { ApiError, bytes, del, dt, get, patch, replaceFile, uploadFile, type Media } from '../api';
import { useCms } from '../context';
import { rememberMedia } from '../components/MediaPicker';
import { Btn, Drawer, EmptyNote, ErrorNote, Field, Input, KV, Loading, Notice, PageHeader, Panel, SearchBox, Select, SelectSm, cx } from '../components/ui';

const FOLDERS = [
  ['general', 'General'],
  ['banners', 'Banners'],
  ['destinations', 'Destinations'],
  ['articles', 'Articles'],
  ['logos', 'Logos'],
] as const;

export function MediaPage() {
  const { cap, toast } = useCms();
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<Media[] | null>(null);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState('');
  const [folder, setFolder] = useState('');
  const [type, setType] = useState('');
  const [uploading, setUploading] = useState<string[]>([]);
  const [sel, setSel] = useState<Media | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    const p = new URLSearchParams({ pageSize: '100' });
    if (q) p.set('q', q);
    if (folder) p.set('folder', folder);
    if (type) p.set('type', type);
    get<{ media: Media[]; total: number }>(`/media?${p}`)
      .then((r) => {
        r.media.forEach(rememberMedia);
        setItems(r.media);
        setTotal(r.total);
      })
      .catch((e) => setErr(e.message));
  }, [q, folder, type]);
  useEffect(load, [load]);
  useEffect(() => {
    if (params.get('upload') && cap('media')) {
      file.current?.click();
      setParams({}, { replace: true });
    }
  }, [params, setParams, cap]);

  const upload = async (files: FileList | File[]) => {
    const list = [...files];
    for (const f of list) {
      setUploading((u) => [...u, f.name]);
      try {
        await uploadFile(f, { folder: folder || 'general', alt: f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ') });
        toast(`Uploaded ${f.name}`);
      } catch (e) {
        toast(`${f.name}: ${e instanceof ApiError ? e.message : 'upload failed'}`, 'error');
      } finally {
        setUploading((u) => u.filter((x) => x !== f.name));
      }
    }
    load();
  };

  return (
    <div>
      <PageHeader
        title="Media library"
        subtitle="Every image used on the site. Uploads are checked, stripped of location data and resized into fast WebP versions automatically."
        actions={
          cap('media') && (
            <>
              <input ref={file} type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={(e) => e.target.files && upload(e.target.files)} />
              <Btn onClick={() => file.current?.click()} loading={uploading.length > 0}>
                <Upload className="h-4 w-4" /> Upload images
              </Btn>
            </>
          )
        }
      />
      <ErrorNote msg={err} />
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <SearchBox value={q} onChange={setQ} placeholder="Search file name or alt text" onSubmit={load} />
          <SelectSm label="Folder" value={folder} onChange={setFolder}>
            <option value="">All folders</option>
            {FOLDERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </SelectSm>
          <SelectSm label="File type" value={type} onChange={setType}>
            <option value="">All types</option>
            <option value="image/jpeg">JPEG</option>
            <option value="image/png">PNG</option>
            <option value="image/webp">WebP</option>
            <option value="image/gif">GIF</option>
          </SelectSm>
          <span className="ml-auto text-xs text-ink-faint">{total} image{total === 1 ? '' : 's'}</span>
        </div>
        <div
          onDragOver={(e) => {
            if (!cap('media')) return;
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            if (cap('media') && e.dataTransfer.files.length) upload(e.dataTransfer.files);
          }}
          className={cx('min-h-[300px] p-4 transition-colors', drag && 'bg-brand-50 ring-2 ring-inset ring-brand-400')}
        >
          {uploading.length > 0 && (
            <p className="mb-3 flex items-center gap-2 text-sm text-ink-soft">
              <Loader2 className="h-4 w-4 animate-spin" /> Uploading {uploading.join(', ')}…
            </p>
          )}
          {!items ? (
            <Loading />
          ) : items.length === 0 ? (
            <EmptyNote>{cap('media') ? 'No images yet. Drag files here or use Upload.' : 'No images yet.'}</EmptyNote>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
              {items.map((m) => (
                <button key={m.id} onClick={() => setSel(m)} className="group overflow-hidden rounded-xl border border-line bg-white text-left hover:border-brand-400 hover:shadow-[var(--shadow-lift)]">
                  <img src={m.url} srcSet={m.srcset} sizes="220px" alt={m.alt} loading="lazy" className="aspect-[4/3] w-full bg-mist object-cover" />
                  <span className="block px-2.5 py-2">
                    <span className="block truncate text-xs font-semibold text-ink">{m.originalName}</span>
                    <span className="block text-[11px] text-ink-faint">{m.width}×{m.height} · {bytes(m.size)}</span>
                    {!m.alt && <span className="mt-1 inline-block rounded bg-marigold-50 px-1.5 text-[10px] font-bold text-marigold-700">No alt text</span>}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </Panel>
      {sel && <MediaDetail m={sel} onClose={() => setSel(null)} onChanged={(m) => (m ? setSel(m) : setSel(null), load())} />}
    </div>
  );
}

function MediaDetail({ m: initial, onClose, onChanged }: { m: Media; onClose: () => void; onChanged: (m: Media | null) => void }) {
  const { cap, toast } = useCms();
  const [m, setM] = useState(initial);
  const [alt, setAlt] = useState(initial.alt);
  const [name, setName] = useState(initial.originalName);
  const [folder, setFolder] = useState(initial.folder);
  const [busy, setBusy] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    get<{ media: Media }>(`/media/${initial.id}`).then((r) => setM(r.media)).catch(() => undefined);
  }, [initial.id]);
  const editable = cap('media');
  const save = async () => {
    setBusy('save');
    try {
      const r = await patch<{ media: Media }>(`/media/${m.id}`, { alt, originalName: name, folder });
      rememberMedia(r.media);
      setM(r.media);
      onChanged(r.media);
      toast('Image details saved');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Save failed', 'error');
    } finally {
      setBusy(null);
    }
  };
  const replace = async (f: File | undefined) => {
    if (!f) return;
    setBusy('replace');
    try {
      const r = await replaceFile(m.id, f);
      rememberMedia(r.media);
      setM(r.media);
      onChanged(r.media);
      toast('Image replaced everywhere it is used');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Replace failed', 'error');
    } finally {
      setBusy(null);
    }
  };
  const remove = async () => {
    if (!window.confirm(`Delete ${m.originalName}? This cannot be undone.`)) return;
    setBusy('delete');
    try {
      await del(`/media/${m.id}`);
      toast('Image deleted');
      onChanged(null);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Delete failed', 'error');
    } finally {
      setBusy(null);
    }
  };
  return (
    <Drawer
      open
      onClose={onClose}
      title={m.originalName}
      footer={
        editable && (
          <div className="flex flex-wrap justify-between gap-2">
            <div className="flex gap-2">
              <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={(e) => replace(e.target.files?.[0])} />
              <Btn variant="secondary" onClick={() => file.current?.click()} loading={busy === 'replace'}>
                <RefreshCw className="h-4 w-4" /> Replace
              </Btn>
              <Btn variant="danger" onClick={remove} loading={busy === 'delete'} disabled={(m.usage ?? 0) > 0} title={(m.usage ?? 0) > 0 ? 'In use — remove it from content first' : undefined}>
                <Trash2 className="h-4 w-4" /> Delete
              </Btn>
            </div>
            <Btn onClick={save} loading={busy === 'save'}>Save details</Btn>
          </div>
        )
      }
    >
      <div className="space-y-5">
        <img src={m.url} srcSet={m.srcset} sizes="480px" alt={m.alt} className="w-full rounded-xl bg-mist object-contain" />
        {(m.usage ?? 0) > 0 ? <Notice>Used by {m.usage} content item{m.usage === 1 ? '' : 's'}. Replacing updates them all; delete is disabled while it’s in use.</Notice> : m.usage === 0 ? <Notice tone="warning">Not used anywhere.</Notice> : null}
        <Field label="Alt text" hint="Describe the image for people using screen readers, e.g. “Phewa Lake at sunrise with boats”." count={alt.length} max={300}>
          <Input value={alt} onChange={(e) => setAlt(e.target.value)} disabled={!editable} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="File name">
            <Input value={name} onChange={(e) => setName(e.target.value)} disabled={!editable} />
          </Field>
          <Field label="Folder">
            <Select value={folder} onChange={(e) => setFolder(e.target.value)} disabled={!editable}>
              {FOLDERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          </Field>
        </div>
        <KV
          items={[
            ['Original type', m.mimeType],
            ['Stored as', 'WebP (optimised)'],
            ['Dimensions', `${m.width} × ${m.height} px`],
            ['File size', bytes(m.size)],
            ['Responsive sizes', m.variants.map((v) => `${v.width}px`).join(', ') || 'Original only'],
            ['Uploaded', dt(m.createdAt)],
          ]}
        />
        <Btn
          variant="ghost"
          size="sm"
          onClick={() => {
            navigator.clipboard?.writeText(new URL(m.url, window.location.origin).toString());
            toast('Image address copied');
          }}
        >
          <Copy className="h-3.5 w-3.5" /> Copy image address
        </Btn>
      </div>
    </Drawer>
  );
}
