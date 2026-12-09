import { useEffect, useState } from 'react';
import type { Airport, SeoFields as Seo } from '@eyatra/shared';
import { NAV_INTERNAL_ROUTES } from '@eyatra/shared';
import { get } from '../api';
import { ImageField } from './MediaPicker';
import { Field, Input, Select, Textarea, Toggle } from './ui';

let airportCache: Promise<Airport[]> | null = null;
export function useAirports() {
  const [list, setList] = useState<Airport[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    airportCache ??= get<{ airports: Airport[] }>('/airports').then((r) => r.airports);
    airportCache.then(setList).catch((e) => {
      airportCache = null;
      setError(e.message);
      setList([]);
    });
  }, []);
  return { airports: list, error };
}

/** Airport picker limited to the airline network (synced sector list). */
export function AirportSelect({ label, value, onChange, optional, hint, disabled }: { label: string; value: string | null | undefined; onChange: (v: string | null) => void; optional?: boolean; hint?: string; disabled?: boolean }) {
  const { airports, error } = useAirports();
  const unknown = value && airports?.length && !airports.some((a) => a.code === value);
  return (
    <Field label={label} required={!optional} error={error ? `Airports unavailable: ${error}` : unknown ? `${value} is not in the airline network` : null} hint={hint ?? 'Only airports served by the airline are listed.'}>
      <Select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} disabled={disabled || !airports}>
        <option value="">{airports ? (optional ? 'None' : 'Choose airport…') : 'Loading airports…'}</option>
        {unknown && <option value={value!}>{value} (not available)</option>}
        {airports?.map((a) => (
          <option key={a.code} value={a.code}>
            {a.city ?? a.name} — {a.code}
          </option>
        ))}
      </Select>
    </Field>
  );
}

const linkProblem = (h: string) => {
  const v = h.trim();
  if (!v || /^https:\/\/\S+$/i.test(v) || /^(mailto:|tel:)\S+$/i.test(v)) return null;
  if (!v.startsWith('/') || v.startsWith('//')) return 'Use a path like /inspiration or a full https:// address';
  if (/^\/(api|admin|cms|checkout|booking|ticket|pay|login|register|forgot-password)(\/|$|\?)/i.test(v)) return 'Operational and sign-in pages can’t be linked';
  return null;
};

/** CTA destination: site path or https URL, with quick picks. */
export function LinkInput({ label, value, onChange, hint, disabled }: { label: string; value: string; onChange: (v: string) => void; hint?: string; disabled?: boolean }) {
  const id = `links-${label.replace(/\W/g, '')}`;
  return (
    <Field label={label} error={linkProblem(value ?? '')} hint={hint ?? 'A page on the site (e.g. /inspiration, /about-us, /flights?origin=KTM&destination=PKR) or a full https:// address.'}>
      <Input value={value ?? ''} onChange={(e) => onChange(e.target.value)} list={id} placeholder="/inspiration" disabled={disabled} />
      <datalist id={id}>
        {NAV_INTERNAL_ROUTES.map((r) => (
          <option key={r.href} value={r.href}>
            {r.label}
          </option>
        ))}
      </datalist>
    </Field>
  );
}

export function TextField({ label, value, onChange, max, hint, required, placeholder, disabled, multiline }: { label: string; value: string | undefined; onChange: (v: string) => void; max?: number; hint?: string; required?: boolean; placeholder?: string; disabled?: boolean; multiline?: boolean }) {
  const v = value ?? '';
  return (
    <Field label={label} count={max ? v.length : undefined} max={max} hint={hint} required={required}>
      {multiline ? <Textarea value={v} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} disabled={disabled} /> : <Input value={v} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} disabled={disabled} />}
    </Field>
  );
}

/** Search-engine and social-sharing fields, with a Google-style preview. */
export function SeoFields({ value, onChange, fallbackTitle, fallbackDescription, path, disabled }: { value: Seo | undefined; onChange: (v: Seo) => void; fallbackTitle: string; fallbackDescription?: string; path: string; disabled?: boolean }) {
  const s = value ?? {};
  const set = (k: keyof Seo, v: unknown) => onChange({ ...s, [k]: v });
  const title = s.title || fallbackTitle;
  const desc = s.description || fallbackDescription || '';
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-white p-4">
        <p className="text-[11px] font-bold uppercase tracking-wider text-ink-faint">Search result preview</p>
        <p className="mt-2 truncate text-xs text-emerald-700">eyatra.com.np{path}</p>
        <p className="truncate text-lg font-semibold text-sky-700">{title.length > 60 ? `${title.slice(0, 60)}…` : title}</p>
        <p className="line-clamp-2 text-sm text-ink-soft">{desc || <i className="text-ink-faint">No description — search engines will pick text from the page.</i>}</p>
      </div>
      <TextField label="SEO title" value={s.title} onChange={(v) => set('title', v)} max={60} hint="Shown in browser tabs and search results. 50–60 characters works best." disabled={disabled} />
      <TextField label="Meta description" value={s.description} onChange={(v) => set('description', v)} max={160} multiline hint="One or two sentences, 70–160 characters." disabled={disabled} />
      <TextField label="Canonical URL" value={s.canonicalUrl} onChange={(v) => set('canonicalUrl', v)} placeholder={path} hint="Leave empty unless this content also lives at another address." disabled={disabled} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Social share title" value={s.ogTitle} onChange={(v) => set('ogTitle', v)} max={90} placeholder={title} disabled={disabled} />
        <TextField label="Social share description" value={s.ogDescription} onChange={(v) => set('ogDescription', v)} max={200} placeholder={desc} disabled={disabled} />
      </div>
      <ImageField label="Social share image" value={s.ogImageId} onChange={(v) => set('ogImageId', v)} hint="1200 × 630 px recommended. Falls back to the featured image." aspect="aspect-[1.91/1]" disabled={disabled} />
      <div className="flex flex-wrap gap-6">
        <Toggle checked={s.robotsIndex !== false} onChange={(v) => set('robotsIndex', v)} label="Show in search engines" hint="Off adds noindex and removes it from the sitemap." disabled={disabled} />
        <Toggle checked={s.robotsFollow !== false} onChange={(v) => set('robotsFollow', v)} label="Let search engines follow links" disabled={disabled} />
      </div>
    </div>
  );
}
