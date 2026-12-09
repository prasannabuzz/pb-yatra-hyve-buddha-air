import { AlertTriangle, ArrowDown, ArrowUp, BadgeCheck, Clock, CreditCard, Globe, Headset, Heart, MapPin, Plane, Plus, Receipt, ShieldCheck, Smartphone, Star, Ticket, Trash2, Zap } from 'lucide-react';

const ICON_LIB = { BadgeCheck, Receipt, ShieldCheck, Smartphone, Headset, Ticket, Clock, CreditCard, Plane, MapPin, Heart, Star, Zap, Globe };
import {
  ARTICLE_CATEGORIES,
  DESTINATION_MOTIFS,
  DISCOUNT_TERMS,
  FEATURE_ICONS,
  PROMOTION_PLACEMENTS,
  PROMOTION_PLACEMENT_LABELS,
  type CmsType,
  type FaqItem,
} from '@eyatra/shared';
import { ImageField } from './MediaPicker';
import { Suspense, lazy } from 'react';

// The editor (TipTap/ProseMirror) is the biggest dependency — load it only when a page or article is opened.
const LazyRichText = lazy(() => import('./RichText').then((m) => ({ default: m.RichText })));
function RichText(p: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <Suspense fallback={<div className="h-72 animate-pulse rounded-xl border border-line bg-mist" />}>
      <LazyRichText {...p} />
    </Suspense>
  );
}
import { AirportSelect, LinkInput, SeoFields, TextField } from './fields';
import { Btn, Field, Input, Notice, SectionHeading, Select, Textarea, Toggle, cx } from './ui';

export type Data = Record<string, any>;

/** Starting data for a new item of each type. */
export const NEW_DATA: Partial<Record<CmsType, Data>> = {
  hero: { heading: '', highlight: '', subheading: '', eyebrow: '', ctaLabel: '', ctaHref: '', showPopularRoutes: true, backgroundImageId: null, desktopImageId: null, mobileImageId: null },
  banner: { description: '', ctaLabel: '', ctaHref: '', theme: 'dark', desktopImageId: null, mobileImageId: null },
  destination: { airportCode: null, region: '', description: '', imageId: null, featured: false, colors: ['#0B5D5B', '#6DBDB6'], motif: 'hills' },
  route: { origin: 'KTM', destination: '', description: '', imageId: null, durationMinutes: null },
  article: { category: 'Travel Guides', author: '', publishDate: null, destinationCode: null, excerpt: '', imageId: null, body: '', seo: { robotsIndex: true, robotsFollow: true } },
  feature: { icon: 'BadgeCheck', description: '' },
  page: { body: '', imageId: null, faqItems: [], seo: { robotsIndex: true, robotsFollow: true } },
  promotion: { placement: 'HOME_SECTION', priority: 0, description: '', imageId: null, ctaLabel: '', ctaHref: '', pricingClaimConfirmed: false },
};

/** Where on the customer site an item shows up (for preview). */
export function previewPath(type: CmsType, slug: string | null) {
  if (type === 'article') return slug ? `/inspiration/${slug}` : '/inspiration';
  if (type === 'page') return slug ? `/${slug}` : '/';
  return '/';
}

interface Props {
  type: CmsType;
  data: Data;
  set: (patch: Data) => void;
  title: string;
  slug: string | null;
  disabled?: boolean;
}

export function TypeForm(p: Props) {
  switch (p.type) {
    case 'hero':
      return <HeroForm {...p} />;
    case 'banner':
      return <BannerForm {...p} />;
    case 'destination':
      return <DestinationForm {...p} />;
    case 'route':
      return <RouteForm {...p} />;
    case 'article':
      return <ArticleForm {...p} />;
    case 'feature':
      return <FeatureForm {...p} />;
    case 'page':
      return <PageForm {...p} />;
    case 'promotion':
      return <PromotionForm {...p} />;
    default:
      return <Notice tone="warning">This content type has its own editor.</Notice>;
  }
}

const Grid = ({ children, cols = 2 }: { children: React.ReactNode; cols?: 2 | 3 }) => <div className={cx('grid gap-4', cols === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>{children}</div>;

function HeroForm({ data, set, disabled }: Props) {
  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <SectionHeading title="Text" hint="The flight search box always sits under this text — it can’t be removed or changed here." />
        <TextField label="Small label above the heading" value={data.eyebrow} onChange={(v) => set({ eyebrow: v })} max={60} disabled={disabled} />
        <Grid>
          <TextField label="Heading" required value={data.heading} onChange={(v) => set({ heading: v })} max={90} disabled={disabled} />
          <TextField label="Highlighted second line" value={data.highlight} onChange={(v) => set({ highlight: v })} max={80} hint="Shown in marigold under the heading." disabled={disabled} />
        </Grid>
        <TextField label="Sub-heading" value={data.subheading} onChange={(v) => set({ subheading: v })} max={240} multiline disabled={disabled} />
        <Toggle checked={data.showPopularRoutes !== false} onChange={(v) => set({ showPopularRoutes: v })} label="Show popular route shortcuts under the search" disabled={disabled} />
      </div>
      <div className="space-y-4">
        <SectionHeading title="Images" hint="Optional. Without images the illustrated Himalayan backdrop is used. Text sits on a dark overlay, so busy photos stay readable." />
        <ImageField label="Background image" value={data.backgroundImageId} onChange={(v) => set({ backgroundImageId: v })} folder="banners" aspect="aspect-[3/1]" disabled={disabled} />
        <Grid>
          <ImageField label="Desktop banner image" value={data.desktopImageId} onChange={(v) => set({ desktopImageId: v })} folder="banners" hint="Wide, 1920 × 800 px or larger. Overrides the background on large screens." disabled={disabled} />
          <ImageField label="Mobile banner image" value={data.mobileImageId} onChange={(v) => set({ mobileImageId: v })} folder="banners" aspect="aspect-[4/5]" hint="Portrait, 900 × 1100 px." disabled={disabled} />
        </Grid>
      </div>
      <div className="space-y-4">
        <SectionHeading title="Call to action (optional)" />
        <Grid>
          <TextField label="Button text" value={data.ctaLabel} onChange={(v) => set({ ctaLabel: v })} max={30} disabled={disabled} />
          <LinkInput label="Button destination" value={data.ctaHref} onChange={(v) => set({ ctaHref: v })} disabled={disabled} />
        </Grid>
      </div>
    </div>
  );
}

function BannerForm({ data, set, disabled }: Props) {
  return (
    <div className="space-y-5">
      <TextField label="Description" value={data.description} onChange={(v) => set({ description: v })} max={240} multiline disabled={disabled} />
      <Grid>
        <ImageField label="Desktop image" value={data.desktopImageId} onChange={(v) => set({ desktopImageId: v })} folder="banners" aspect="aspect-[16/6]" hint="1600 × 600 px recommended." disabled={disabled} />
        <ImageField label="Mobile image" value={data.mobileImageId} onChange={(v) => set({ mobileImageId: v })} folder="banners" aspect="aspect-[4/5]" hint="Optional. Falls back to the desktop image." disabled={disabled} />
      </Grid>
      <Grid>
        <TextField label="Button text" value={data.ctaLabel} onChange={(v) => set({ ctaLabel: v })} max={30} disabled={disabled} />
        <LinkInput label="Button destination" value={data.ctaHref} onChange={(v) => set({ ctaHref: v })} disabled={disabled} />
      </Grid>
      <Field label="Text colour">
        <Select value={data.theme ?? 'dark'} onChange={(e) => set({ theme: e.target.value })} disabled={disabled}>
          <option value="dark">White text on dark overlay</option>
          <option value="light">Dark text on light overlay</option>
        </Select>
      </Field>
    </div>
  );
}

function DestinationForm({ data, set, disabled }: Props) {
  const colors: [string, string] = data.colors ?? ['#0B5D5B', '#6DBDB6'];
  return (
    <div className="space-y-5">
      <Grid>
        <AirportSelect label="Airport" optional value={data.airportCode} onChange={(v) => set({ airportCode: v })} hint="The card searches flights from Kathmandu to this airport. Leave empty for a non-flight destination." disabled={disabled} />
        <TextField label="Region / province" value={data.region} onChange={(v) => set({ region: v })} max={40} disabled={disabled} />
      </Grid>
      <TextField label="Description" value={data.description} onChange={(v) => set({ description: v })} max={300} multiline disabled={disabled} />
      <ImageField label="Destination photo" value={data.imageId} onChange={(v) => set({ imageId: v })} folder="destinations" aspect="aspect-[4/3]" hint="Landscape, 1200 × 900 px. Without a photo an illustrated card is generated from the colours below." disabled={disabled} />
      <Toggle checked={!!data.featured} onChange={(v) => set({ featured: v })} label="Featured" hint="Featured destinations are shown first and larger." disabled={disabled} />
      <details className="rounded-xl border border-line bg-cloud p-4">
        <summary className="cursor-pointer text-sm font-semibold text-ink">Illustration fallback</summary>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <Field label="Colour 1">
            <Input type="color" value={colors[0]} onChange={(e) => set({ colors: [e.target.value, colors[1]] })} className="h-10 p-1" disabled={disabled} />
          </Field>
          <Field label="Colour 2">
            <Input type="color" value={colors[1]} onChange={(e) => set({ colors: [colors[0], e.target.value] })} className="h-10 p-1" disabled={disabled} />
          </Field>
          <Field label="Motif">
            <Select value={data.motif ?? 'hills'} onChange={(e) => set({ motif: e.target.value })} disabled={disabled}>
              {DESTINATION_MOTIFS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </Select>
          </Field>
        </div>
      </details>
    </div>
  );
}

function RouteForm({ data, set, disabled }: Props) {
  return (
    <div className="space-y-5">
      <Notice>Routes link to a live search. Fares and seats are never stored here — they always come from the airline when the customer searches.</Notice>
      <Grid>
        <AirportSelect label="From" value={data.origin} onChange={(v) => set({ origin: v })} disabled={disabled} />
        <AirportSelect label="To" value={data.destination} onChange={(v) => set({ destination: v })} disabled={disabled} />
      </Grid>
      <Grid>
        <Field label="Typical flight time (minutes)" hint="Optional, shown as “~25 min”. Use the airline’s published block time.">
          <Input type="number" min={5} max={600} value={data.durationMinutes ?? ''} onChange={(e) => set({ durationMinutes: e.target.value ? Number(e.target.value) : null })} disabled={disabled} />
        </Field>
      </Grid>
      <TextField label="Promotional description" value={data.description} onChange={(v) => set({ description: v })} max={240} multiline hint="Describe the destination, not prices or availability." disabled={disabled} />
      <ImageField label="Display image" value={data.imageId} onChange={(v) => set({ imageId: v })} folder="destinations" aspect="aspect-[4/3]" disabled={disabled} />
    </div>
  );
}

function ArticleForm({ data, set, title, slug, disabled }: Props) {
  return (
    <div className="space-y-6">
      <Grid cols={3}>
        <Field label="Category" required>
          <Select value={data.category} onChange={(e) => set({ category: e.target.value })} disabled={disabled}>
            {ARTICLE_CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <TextField label="Author" value={data.author} onChange={(v) => set({ author: v })} max={80} disabled={disabled} />
        <Field label="Publication date" hint="Shown on the article. Defaults to when it goes live.">
          <Input type="date" value={data.publishDate ?? ''} onChange={(e) => set({ publishDate: e.target.value || null })} disabled={disabled} />
        </Field>
      </Grid>
      <AirportSelect label="Related destination" optional value={data.destinationCode} onChange={(v) => set({ destinationCode: v })} hint="Adds a “Find flights” button to this airport." disabled={disabled} />
      <TextField label="Short description" value={data.excerpt} onChange={(v) => set({ excerpt: v })} max={300} multiline hint="Shown on cards and as the default meta description." disabled={disabled} />
      <ImageField label="Featured image" value={data.imageId} onChange={(v) => set({ imageId: v })} folder="articles" disabled={disabled} />
      <div>
        <p className="mb-1.5 text-sm font-semibold text-ink">Content</p>
        <RichText value={data.body ?? ''} onChange={(v) => set({ body: v })} disabled={disabled} />
      </div>
      <details className="rounded-xl border border-line bg-cloud p-4" open>
        <summary className="cursor-pointer text-sm font-bold text-ink">SEO & sharing</summary>
        <div className="mt-4">
          <SeoFields value={data.seo} onChange={(v) => set({ seo: v })} fallbackTitle={title} fallbackDescription={data.excerpt} path={`/inspiration/${slug ?? ''}`} disabled={disabled} />
        </div>
      </details>
    </div>
  );
}

function FeatureForm({ data, set, disabled }: Props) {
  const lib = ICON_LIB as Record<string, typeof Star>;
  return (
    <div className="space-y-5">
      <TextField label="Description" value={data.description} onChange={(v) => set({ description: v })} max={240} multiline disabled={disabled} />
      <div>
        <p className="text-sm font-semibold text-ink">Icon</p>
        <div className="mt-2 grid grid-cols-7 gap-2 sm:grid-cols-10">
          {FEATURE_ICONS.map((n) => {
            const I = lib[n];
            return (
              <button key={n} type="button" disabled={disabled} onClick={() => set({ icon: n })} title={n} aria-label={n} aria-pressed={data.icon === n} className={cx('flex aspect-square items-center justify-center rounded-xl border', data.icon === n ? 'border-brand-600 bg-brand-50 text-brand-700 ring-4 ring-brand-100' : 'border-line text-ink-soft hover:border-brand-300')}>
                {I && <I className="h-5 w-5" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function FaqEditor({ items, onChange, disabled }: { items: FaqItem[]; onChange: (v: FaqItem[]) => void; disabled?: boolean }) {
  const move = (i: number, d: number) => {
    const n = [...items];
    const [x] = n.splice(i, 1);
    n.splice(i + d, 0, x);
    onChange(n);
  };
  return (
    <div className="space-y-3">
      {items.map((f, i) => (
        <div key={i} className="rounded-xl border border-line bg-white p-3">
          <div className="flex items-start gap-2">
            <span className="mt-2 w-6 shrink-0 text-center text-xs font-bold text-ink-faint">{i + 1}</span>
            <div className="flex-1 space-y-2">
              <Input value={f.q} onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))} placeholder="Question" disabled={disabled} />
              <Textarea value={f.a} onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))} placeholder="Answer" disabled={disabled} />
            </div>
            {!disabled && (
              <div className="flex flex-col gap-1">
                <Btn size="sm" variant="ghost" type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="h-3.5 w-3.5" /></Btn>
                <Btn size="sm" variant="ghost" type="button" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="h-3.5 w-3.5" /></Btn>
                <Btn size="sm" variant="ghost" type="button" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label="Remove question"><Trash2 className="h-3.5 w-3.5 text-rhodo-600" /></Btn>
              </div>
            )}
          </div>
        </div>
      ))}
      {!disabled && (
        <Btn variant="secondary" type="button" onClick={() => onChange([...items, { q: '', a: '' }])}>
          <Plus className="h-4 w-4" /> Add question
        </Btn>
      )}
    </div>
  );
}

function PageForm({ data, set, title, slug, disabled }: Props) {
  return (
    <div className="space-y-6">
      <div>
        <p className="mb-1.5 text-sm font-semibold text-ink">Content</p>
        <RichText value={data.body ?? ''} onChange={(v) => set({ body: v })} disabled={disabled} />
      </div>
      <ImageField label="Featured image" value={data.imageId} onChange={(v) => set({ imageId: v })} hint="Optional banner at the top of the page." aspect="aspect-[3/1]" disabled={disabled} />
      <details className="rounded-xl border border-line bg-cloud p-4" open={(data.faqItems ?? []).length > 0}>
        <summary className="cursor-pointer text-sm font-bold text-ink">Questions & answers ({(data.faqItems ?? []).length})</summary>
        <p className="mt-1 text-xs text-ink-faint">Shown as an accordion under the content. The FAQs page also feeds the Help centre.</p>
        <div className="mt-4">
          <FaqEditor items={data.faqItems ?? []} onChange={(v) => set({ faqItems: v })} disabled={disabled} />
        </div>
      </details>
      <details className="rounded-xl border border-line bg-cloud p-4" open>
        <summary className="cursor-pointer text-sm font-bold text-ink">SEO & sharing</summary>
        <div className="mt-4">
          <SeoFields value={data.seo} onChange={(v) => set({ seo: v })} fallbackTitle={title} path={`/${slug ?? ''}`} disabled={disabled} />
        </div>
      </details>
    </div>
  );
}

function PromotionForm({ data, set, title, disabled }: Props) {
  const claims = DISCOUNT_TERMS.test(`${title} ${data.description ?? ''} ${data.ctaLabel ?? ''}`);
  return (
    <div className="space-y-5">
      <Grid>
        <Field label="Where it appears" required>
          <Select value={data.placement} onChange={(e) => set({ placement: e.target.value })} disabled={disabled}>
            {PROMOTION_PLACEMENTS.map((p) => (
              <option key={p} value={p}>
                {PROMOTION_PLACEMENT_LABELS[p]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Display priority" hint="0–100. Higher shows first when several campaigns share a spot.">
          <Input type="number" min={0} max={100} value={data.priority ?? 0} onChange={(e) => set({ priority: Number(e.target.value) })} disabled={disabled} />
        </Field>
      </Grid>
      <TextField label="Campaign description" value={data.description} onChange={(v) => set({ description: v })} max={300} multiline disabled={disabled} />
      <ImageField label="Promotional banner" value={data.imageId} onChange={(v) => set({ imageId: v })} folder="banners" aspect="aspect-[16/6]" hint="Not used by the announcement bar." disabled={disabled} />
      <Grid>
        <TextField label="Button text" value={data.ctaLabel} onChange={(v) => set({ ctaLabel: v })} max={30} disabled={disabled} />
        <LinkInput label="Button destination" value={data.ctaHref} onChange={(v) => set({ ctaHref: v })} disabled={disabled} />
      </Grid>
      <div className={cx('rounded-xl border p-4', claims ? 'border-marigold-200 bg-marigold-50' : 'border-line bg-cloud')}>
        <p className="flex items-center gap-2 text-sm font-bold text-ink">
          <AlertTriangle className={cx('h-4 w-4', claims ? 'text-marigold-600' : 'text-ink-faint')} /> Pricing claims
        </p>
        <p className="mt-1 text-sm text-ink-soft">
          eYatra has no discount or coupon engine: every fare comes from the airline. Don’t promise discounts, cashback or promo codes unless a real pricing integration honours them.
          {claims && <b className="text-marigold-700"> This campaign’s wording looks like a discount, so it can’t be published until you confirm.</b>}
        </p>
        <div className="mt-3">
          <Toggle checked={!!data.pricingClaimConfirmed} onChange={(v) => set({ pricingClaimConfirmed: v })} label="Pricing confirmed" hint="I’ve checked that any offer mentioned is honoured by actual airline pricing at booking." disabled={disabled} />
        </div>
      </div>
    </div>
  );
}
