import { useCallback, useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Search, Trash2, Upload } from 'lucide-react';
import { ApiError, get, uploadFile, type Media } from '../api';
import { useCms } from '../context';
import { Btn, EmptyNote, Modal, cx } from './ui';

const cache = new Map<string, Media>();

export function useMedia(id: string | null | undefined) {
  const [m, setM] = useState<Media | null>(id ? cache.get(id) ?? null : null);
  useEffect(() => {
    if (!id) return setM(null);
    if (cache.has(id)) return setM(cache.get(id)!);
    let live = true;
    get<{ media: Media }>(`/media/${id}`)
      .then((r) => {
        cache.set(id, r.media);
        if (live) setM(r.media);
      })
      .catch(() => live && setM(null));
    return () => {
      live = false;
    };
  }, [id]);
  return m;
}
export const rememberMedia = (m: Media) => cache.set(m.id, m);

/** Grid of library images with upload; resolves to the chosen media. */
export function MediaPicker({ open, onClose, onPick, folder = 'general' }: { open: boolean; onClose: () => void; onPick: (m: Media) => void; folder?: string }) {
  const { cap, toast } = useCms();
  const [items, setItems] = useState<Media[] | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const load = useCallback(() => {
    get<{ media: Media[] }>(`/media?pageSize=60${q ? `&q=${encodeURIComponent(q)}` : ''}`)
      .then((r) => {
        r.media.forEach(rememberMedia);
        setItems(r.media);
      })
      .catch(() => setItems([]));
  }, [q]);
  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const upload = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const { media } = await uploadFile(f, { folder, alt: f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ') });
      rememberMedia(media);
      toast('Image uploaded — remember to check its alt text');
      onPick(media);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Upload failed', 'error');
    } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="Choose an image"
      footer={
        cap('media') ? (
          <>
            <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
            <Btn onClick={() => file.current?.click()} loading={busy}>
              <Upload className="h-4 w-4" /> Upload new image
            </Btn>
          </>
        ) : undefined
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          load();
        }}
        className="relative mb-4 max-w-sm"
      >
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or alt text" className="h-9 w-full rounded-lg border border-line-strong pl-9 pr-3 text-sm focus:border-brand-500 focus:outline-none" />
      </form>
      {!items ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-ink-faint" />
        </div>
      ) : items.length === 0 ? (
        <EmptyNote>No images yet. Upload one to get started.</EmptyNote>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
          {items.map((m) => (
            <button key={m.id} onClick={() => onPick(m)} className="group overflow-hidden rounded-xl border border-line text-left hover:border-brand-500 hover:ring-4 hover:ring-brand-100">
              <img src={m.url} srcSet={m.srcset} sizes="200px" alt={m.alt} className="aspect-[4/3] w-full bg-mist object-cover" loading="lazy" />
              <span className="block truncate px-2 py-1.5 text-xs font-semibold text-ink">{m.originalName}</span>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

/** Form field: thumbnail + choose/replace/remove. Stores the media id. */
export function ImageField({ label, value, onChange, hint, folder, aspect = 'aspect-[16/9]', disabled }: { label: string; value: string | null | undefined; onChange: (id: string | null) => void; hint?: string; folder?: string; aspect?: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const m = useMedia(value);
  return (
    <div>
      <p className="text-sm font-semibold text-ink">{label}</p>
      <div className={cx('mt-1.5 overflow-hidden rounded-xl border border-dashed border-line-strong bg-cloud', aspect)}>
        {value && m ? (
          <div className="group relative h-full w-full">
            <img src={m.url} srcSet={m.srcset} sizes="400px" alt={m.alt} className="h-full w-full object-cover" />
            {!disabled && (
              <div className="absolute inset-0 flex items-center justify-center gap-2 bg-ink/50 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                <Btn size="sm" variant="secondary" type="button" onClick={() => setOpen(true)}>
                  Replace
                </Btn>
                <Btn size="sm" variant="danger" type="button" onClick={() => onChange(null)} aria-label="Remove image">
                  <Trash2 className="h-3.5 w-3.5" />
                </Btn>
              </div>
            )}
          </div>
        ) : (
          <button type="button" disabled={disabled} onClick={() => setOpen(true)} className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-sm font-semibold text-ink-soft hover:bg-brand-50/50 hover:text-brand-700 disabled:cursor-not-allowed">
            <ImagePlus className="h-6 w-6" />
            Choose image
          </button>
        )}
      </div>
      {m && <p className="mt-1 truncate text-[11px] text-ink-faint">Alt text: {m.alt || <b className="text-marigold-700">missing — add it in the media library</b>}</p>}
      {hint && <p className="mt-1 text-xs text-ink-faint">{hint}</p>}
      <MediaPicker
        open={open}
        folder={folder}
        onClose={() => setOpen(false)}
        onPick={(x) => {
          onChange(x.id);
          setOpen(false);
        }}
      />
    </div>
  );
}
