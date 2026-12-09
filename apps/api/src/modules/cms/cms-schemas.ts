import sanitizeHtml from 'sanitize-html';
import { z } from 'zod';
import {
  ARTICLE_CATEGORIES,
  CMS_MAX_HTML,
  DESTINATION_MOTIFS,
  FEATURE_ICONS,
  HOME_SECTION_KEYS,
  PROMOTION_PLACEMENTS,
  RESERVED_PAGE_SLUGS,
  type CmsType,
} from '@eyatra/shared';

// ------------------------------------------------------------------ rich text

const RICH_TEXT: sanitizeHtml.IOptions = {
  allowedTags: ['h2', 'h3', 'h4', 'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'ul', 'ol', 'li', 'a', 'img', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'blockquote', 'hr', 'code', 'pre', 'figure', 'figcaption'],
  allowedAttributes: {
    a: ['href', 'title', 'target', 'rel'],
    img: ['src', 'alt', 'title', 'width', 'height'],
    th: ['colspan', 'rowspan'],
    td: ['colspan', 'rowspan'],
  },
  allowedSchemes: ['https', 'mailto', 'tel'],
  allowedSchemesByTag: { img: ['https'] },
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  transformTags: {
    h1: 'h2', // the page template owns the <h1>
    a: (tagName, attribs) => {
      const out = { ...attribs };
      if (out.target && out.target !== '_blank') delete out.target;
      if (out.target === '_blank') out.rel = 'noopener noreferrer';
      return { tagName, attribs: out };
    },
  },
  exclusiveFilter: (frame) => frame.tag === 'img' && !/^(https:\/\/|\/api\/cms\/media\/)/.test(frame.attribs.src ?? ''),
};

/** Sanitise editor HTML: allow-listed tags/attributes, safe URL schemes only. */
export const sanitizeRichText = (html: string) => sanitizeHtml(html, RICH_TEXT).trim();

/** Strip all markup from plain-text fields. */
const plain = (max: number) =>
  z
    .string()
    .max(max * 2)
    .transform((s) => sanitizeHtml(s, { allowedTags: [], allowedAttributes: {} }).replace(/&amp;/g, '&').trim())
    .pipe(z.string().max(max));

const optPlain = (max: number) => plain(max).optional().default('');

// ------------------------------------------------------------------ links

/** Customer routes content may never link to (operational, auth and internal tools). */
export const FORBIDDEN_LINK_PREFIXES = ['/api', '/admin', '/cms', '/checkout', '/booking', '/ticket', '/pay', '/login', '/register', '/forgot-password', '/cms-preview', '/preview', '/design-preview'];

export function linkProblem(href: string): string | null {
  const h = href.trim();
  if (!h) return null;
  if (/^https:\/\/[^\s]+$/i.test(h)) return null;
  if (/^(mailto:|tel:)[^\s]+$/i.test(h)) return null;
  if (!h.startsWith('/') || h.startsWith('//')) return 'Use a site path starting with "/" or a full https:// address';
  const path = h.split(/[?#]/)[0].toLowerCase();
  if (FORBIDDEN_LINK_PREFIXES.some((p) => path === p || path.startsWith(p + '/'))) return `Links to ${path} are not allowed (operational or sign-in route)`;
  return null;
}

const href = z
  .string()
  .trim()
  .max(500)
  .superRefine((v, ctx) => {
    const p = linkProblem(v);
    if (p) ctx.addIssue({ code: 'custom', message: p });
  });
const optHref = href.optional().default('');

const imageId = z.string().uuid().nullish().transform((v) => v ?? null);
const airport = z.string().trim().toUpperCase().regex(/^[A-Z]{3,4}$/, 'Use the airport code, e.g. PKR');
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens');

export const pageSlugSchema = slugSchema.refine((s) => !RESERVED_PAGE_SLUGS.includes(s), 'This URL is used by the booking site — choose another');

const seo = z
  .object({
    title: optPlain(70),
    description: optPlain(170),
    canonicalUrl: z
      .string()
      .trim()
      .max(500)
      .refine((v) => !v || /^https:\/\/[^\s]+$/.test(v) || /^\/[^\s/][^\s]*$|^\/$/.test(v), 'Canonical URL must be https:// or a site path')
      .optional()
      .default(''),
    ogTitle: optPlain(90),
    ogDescription: optPlain(200),
    ogImageId: imageId,
    robotsIndex: z.boolean().optional().default(true),
    robotsFollow: z.boolean().optional().default(true),
  })
  .optional()
  .default({ robotsIndex: true, robotsFollow: true } as never);

const richText = z
  .string()
  .max(CMS_MAX_HTML, 'Content is too long')
  .transform(sanitizeRichText);

// ------------------------------------------------------------------ per-type data

const navItem: z.ZodType<any> = z.lazy(() =>
  z.object({
    id: z.string().min(1).max(40),
    label: plain(40).pipe(z.string().min(1, 'Menu label is required')),
    kind: z.enum(['internal', 'page', 'external']),
    href: z.string().trim().min(1, 'Link is required').max(500),
    enabled: z.boolean().default(true),
    newTab: z.boolean().optional().default(false),
    children: z.array(navItem).max(12).optional().default([]),
  }).superRefine((v, ctx) => {
    if (v.kind === 'external' && !/^https:\/\/[^\s]+$/i.test(v.href)) ctx.addIssue({ code: 'custom', path: ['href'], message: 'External links must start with https://' });
    if (v.kind !== 'external') {
      const p = linkProblem(v.href);
      if (p || !v.href.startsWith('/')) ctx.addIssue({ code: 'custom', path: ['href'], message: p ?? 'Internal links must start with "/"' });
    }
  }),
);

const footerLink = z.object({ label: plain(60).pipe(z.string().min(1)), href });

export const TYPE_SCHEMAS: Record<CmsType, z.ZodTypeAny> = {
  homepage: z.object({
    sections: z
      .array(
        z.object({
          key: z.enum(HOME_SECTION_KEYS),
          enabled: z.boolean(),
          eyebrow: optPlain(60),
          title: optPlain(120),
          subtitle: optPlain(240),
        }),
      )
      .max(HOME_SECTION_KEYS.length)
      .refine((s) => new Set(s.map((x) => x.key)).size === s.length, 'Each section can appear once'),
    whyChooseBody: optPlain(400),
    seo,
  }),
  hero: z.object({
    eyebrow: optPlain(60),
    heading: plain(90).pipe(z.string().min(3, 'Heading is required')),
    highlight: optPlain(80),
    subheading: optPlain(240),
    backgroundImageId: imageId,
    desktopImageId: imageId,
    mobileImageId: imageId,
    ctaLabel: optPlain(30),
    ctaHref: optHref,
    showPopularRoutes: z.boolean().optional().default(true),
  }),
  banner: z.object({
    description: optPlain(240),
    desktopImageId: imageId,
    mobileImageId: imageId,
    ctaLabel: optPlain(30),
    ctaHref: optHref,
    theme: z.enum(['dark', 'light']).optional().default('dark'),
  }),
  destination: z.object({
    airportCode: airport.nullish().or(z.literal('')).transform((v) => v || null),
    region: optPlain(40),
    description: optPlain(300),
    imageId,
    featured: z.boolean().optional().default(false),
    colors: z.tuple([hex, hex]).optional(),
    motif: z.enum(DESTINATION_MOTIFS).optional(),
  }),
  route: z
    .object({
      origin: airport,
      destination: airport,
      description: optPlain(240),
      imageId,
      durationMinutes: z.coerce.number().int().min(5).max(600).nullish().transform((v) => v ?? null),
    })
    .refine((v) => v.origin !== v.destination, { path: ['destination'], message: 'Origin and destination must differ' }),
  article: z.object({
    excerpt: optPlain(300),
    imageId,
    body: richText,
    author: optPlain(80),
    category: z.enum(ARTICLE_CATEGORIES),
    publishDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().or(z.literal('')).transform((v) => v || null),
    destinationCode: airport.nullish().or(z.literal('')).transform((v) => v || null),
    seo,
  }),
  feature: z.object({
    description: optPlain(240),
    icon: z.enum(FEATURE_ICONS),
  }),
  page: z.object({
    body: richText.optional().default(''),
    imageId,
    faqItems: z
      .array(z.object({ q: plain(200).pipe(z.string().min(3)), a: plain(2000).pipe(z.string().min(1)) }))
      .max(100)
      .optional()
      .default([]),
    seo,
  }),
  promotion: z.object({
    description: optPlain(300),
    imageId,
    ctaLabel: optPlain(30),
    ctaHref: optHref,
    placement: z.enum(PROMOTION_PLACEMENTS),
    priority: z.coerce.number().int().min(0).max(100).optional().default(0),
    pricingClaimConfirmed: z.boolean().optional().default(false),
  }),
  navigation: z.object({ items: z.array(navItem).max(12) }),
  footer: z.object({
    description: optPlain(400),
    companyName: optPlain(120),
    address: optPlain(200),
    registration: optPlain(120),
    contact: z.object({
      phoneDisplay: optPlain(30),
      phoneHref: z.string().trim().max(40).regex(/^(tel:\+?[0-9]{6,15})?$/, 'Use tel:+977…').optional().default(''),
      mobileDisplay: optPlain(30),
      email: z.string().trim().max(120).refine((v) => !v || z.string().email().safeParse(v).success, 'Invalid email').optional().default(''),
      hours: optPlain(30),
    }),
    columns: z.array(z.object({ title: plain(40).pipe(z.string().min(1)), links: z.array(footerLink).max(12) })).max(5),
    legalLinks: z.array(footerLink).max(10),
    social: z.array(z.object({ platform: z.enum(['facebook', 'instagram', 'x', 'youtube', 'tiktok', 'linkedin']), url: z.string().trim().regex(/^https:\/\/[^\s]+$/, 'Use a full https:// address') })).max(8),
    copyright: optPlain(200),
    paymentMethods: z.array(z.object({ name: plain(30).pipe(z.string().min(1)), imageId })).max(10),
  }),
};

/** Common entry fields (columns, not data). */
export const entryMetaSchema = z.object({
  title: plain(200).pipe(z.string().min(2, 'Title is required')),
  slug: z.string().trim().max(120).nullish(),
  startsAt: z.string().datetime({ offset: true }).nullish(),
  endsAt: z.string().datetime({ offset: true }).nullish(),
  displayOrder: z.coerce.number().int().min(0).max(10_000).optional(),
  isActive: z.boolean().optional(),
  assignedTo: z.string().uuid().nullish(),
});

/** Every `…ImageId` value in a data object (deep). */
export function collectImageIds(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => collectImageIds(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (/ImageId$|^imageId$/.test(k) && typeof v === 'string') out.add(v);
      else collectImageIds(v, out);
    }
  }
  return out;
}
