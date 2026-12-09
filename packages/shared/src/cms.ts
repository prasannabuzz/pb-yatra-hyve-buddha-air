/**
 * eYatra CMS contract shared by the API (validation, seed), the CMS app (forms)
 * and the customer app (rendering). Content is marketing copy only: fares,
 * seats and schedules always come from the airline integration.
 */

// ------------------------------------------------------------------ roles & permissions

export const CMS_ROLES = ['SUPER_ADMIN', 'CONTENT_MANAGER', 'CONTENT_EDITOR', 'MARKETING_MANAGER'] as const;
export type CmsRole = (typeof CMS_ROLES)[number];

export const CMS_ROLE_LABELS: Record<CmsRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  CONTENT_MANAGER: 'Content Manager',
  CONTENT_EDITOR: 'Content Editor',
  MARKETING_MANAGER: 'Marketing Manager',
};

/** Content areas a role may edit. */
export const CMS_AREAS = ['homepage', 'banners', 'destinations', 'routes', 'articles', 'pages', 'promotions', 'navigation', 'footer', 'seo'] as const;
export type CmsArea = (typeof CMS_AREAS)[number];

/** Actions beyond editing. */
export const CMS_CAPABILITIES = ['publish', 'approve', 'media', 'users', 'settings', 'activity'] as const;
export type CmsCapability = (typeof CMS_CAPABILITIES)[number];

export interface CmsRolePolicy {
  areas: CmsArea[];
  capabilities: CmsCapability[];
  /** Only content the user created or was assigned. */
  ownOnly: boolean;
}
export type CmsPermissionMatrix = Record<CmsRole, CmsRolePolicy>;

export const DEFAULT_CMS_PERMISSIONS: CmsPermissionMatrix = {
  SUPER_ADMIN: { areas: [...CMS_AREAS], capabilities: [...CMS_CAPABILITIES], ownOnly: false },
  CONTENT_MANAGER: { areas: ['homepage', 'destinations', 'routes', 'pages', 'articles', 'navigation', 'footer'], capabilities: ['media', 'activity'], ownOnly: false },
  CONTENT_EDITOR: { areas: ['destinations', 'routes', 'pages', 'articles'], capabilities: ['media'], ownOnly: true },
  MARKETING_MANAGER: { areas: ['banners', 'promotions', 'articles', 'seo'], capabilities: ['media', 'activity'], ownOnly: false },
};

// ------------------------------------------------------------------ content types & workflow

export const CMS_STATUSES = ['DRAFT', 'IN_REVIEW', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED'] as const;
export type CmsStatus = (typeof CMS_STATUSES)[number];

export const CMS_TYPES = ['homepage', 'hero', 'banner', 'destination', 'route', 'article', 'feature', 'page', 'promotion', 'navigation', 'footer'] as const;
export type CmsType = (typeof CMS_TYPES)[number];

export const CMS_SINGLETONS: CmsType[] = ['homepage', 'navigation', 'footer'];

/** Which permission area governs each content type. */
export const CMS_TYPE_AREA: Record<CmsType, CmsArea> = {
  homepage: 'homepage',
  hero: 'homepage',
  feature: 'homepage',
  banner: 'banners',
  destination: 'destinations',
  route: 'routes',
  article: 'articles',
  page: 'pages',
  promotion: 'promotions',
  navigation: 'navigation',
  footer: 'footer',
};

export const CMS_TYPE_LABELS: Record<CmsType, { one: string; many: string }> = {
  homepage: { one: 'Homepage layout', many: 'Homepage layout' },
  hero: { one: 'Hero', many: 'Hero section' },
  banner: { one: 'Banner', many: 'Homepage banners' },
  destination: { one: 'Destination', many: 'Popular destinations' },
  route: { one: 'Route', many: 'Popular routes' },
  article: { one: 'Article', many: 'Travel inspiration' },
  feature: { one: 'Feature', many: 'Why choose eYatra' },
  page: { one: 'Page', many: 'Pages' },
  promotion: { one: 'Promotion', many: 'Promotions & campaigns' },
  navigation: { one: 'Navigation', many: 'Navigation' },
  footer: { one: 'Footer', many: 'Footer' },
};

/** Types with a public URL slug. */
export const CMS_SLUG_TYPES: CmsType[] = ['article', 'page'];

/** Page slugs that would shadow customer-app routes. */
export const RESERVED_PAGE_SLUGS = [
  'flights', 'checkout', 'booking', 'ticket', 'manage', 'status', 'help', 'login', 'register', 'forgot-password', 'account', 'pay',
  'inspiration', 'cms-preview', 'preview', 'design-preview', 'api', 'admin', 'cms', 'sitemap.xml', 'robots.txt', 'assets', 'media',
];

export const ARTICLE_CATEGORIES = ['Travel Guides', 'Destination Guides', 'Travel Tips', 'Nepal Tourism', 'Travel News'] as const;

export const PROMOTION_PLACEMENTS = ['SITE_BANNER', 'HOME_STRIP', 'HOME_SECTION', 'RESULTS_TOP'] as const;
export type PromotionPlacement = (typeof PROMOTION_PLACEMENTS)[number];
export const PROMOTION_PLACEMENT_LABELS: Record<PromotionPlacement, string> = {
  SITE_BANNER: 'Announcement bar (every page)',
  HOME_STRIP: 'Homepage — under the search',
  HOME_SECTION: 'Homepage — campaign section',
  RESULTS_TOP: 'Flight results — top of list',
};

/** Words that suggest a fare discount. Promotions using them need an explicit pricing confirmation. */
export const DISCOUNT_TERMS = /\b(\d+\s?%|percent|discount|off\b|coupon|promo ?code|voucher|cashback|cash back|save npr|free flight|half price)/i;

/** Icons allowed for "Why choose eYatra" features (lucide names). */
export const FEATURE_ICONS = ['BadgeCheck', 'Receipt', 'ShieldCheck', 'Smartphone', 'Headset', 'Ticket', 'Clock', 'CreditCard', 'Plane', 'MapPin', 'Heart', 'Star', 'Zap', 'Globe'] as const;
export type FeatureIcon = (typeof FEATURE_ICONS)[number];

export const DESTINATION_MOTIFS = ['lake', 'peaks', 'temple', 'jungle', 'plains', 'hills'] as const;

/** Internal customer routes the navigation may link to (beyond CMS pages). */
export const NAV_INTERNAL_ROUTES = [
  { href: '/', label: 'Flights (home)' },
  { href: '/manage', label: 'Manage booking' },
  { href: '/status', label: 'Flight status' },
  { href: '/help', label: 'Help centre' },
  { href: '/inspiration', label: 'Travel inspiration' },
  { href: '/account', label: 'My trips' },
] as const;

// ------------------------------------------------------------------ data shapes

export interface SeoFields {
  title?: string;
  description?: string;
  canonicalUrl?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImageId?: string | null;
  robotsIndex?: boolean;
  robotsFollow?: boolean;
}

export interface HomeSection {
  key: HomeSectionKey;
  enabled: boolean;
  eyebrow?: string;
  title?: string;
  subtitle?: string;
}
export const HOME_SECTION_KEYS = ['trust', 'banners', 'campaigns', 'routes', 'destinations', 'howItWorks', 'inspiration', 'whyChoose', 'support'] as const;
export type HomeSectionKey = (typeof HOME_SECTION_KEYS)[number];
export const HOME_SECTION_LABELS: Record<HomeSectionKey, string> = {
  trust: 'Trust strip',
  banners: 'Homepage banners',
  campaigns: 'Campaigns (promotions)',
  routes: 'Popular routes',
  destinations: 'Popular destinations',
  howItWorks: 'How booking works',
  inspiration: 'Travel inspiration',
  whyChoose: 'Why choose eYatra',
  support: 'Customer support',
};

export interface HomepageData {
  sections: HomeSection[];
  whyChooseBody?: string;
  seo?: SeoFields;
}
export interface HeroData {
  eyebrow?: string;
  heading: string;
  highlight?: string;
  subheading?: string;
  backgroundImageId?: string | null;
  desktopImageId?: string | null;
  mobileImageId?: string | null;
  ctaLabel?: string;
  ctaHref?: string;
  showPopularRoutes?: boolean;
}
export interface BannerData {
  description?: string;
  desktopImageId?: string | null;
  mobileImageId?: string | null;
  ctaLabel?: string;
  ctaHref?: string;
  theme?: 'dark' | 'light';
}
export interface DestinationData {
  airportCode?: string | null;
  region?: string;
  description?: string;
  imageId?: string | null;
  featured?: boolean;
  colors?: [string, string];
  motif?: (typeof DESTINATION_MOTIFS)[number];
}
export interface RouteData {
  origin: string;
  destination: string;
  description?: string;
  imageId?: string | null;
  durationMinutes?: number | null;
}
export interface ArticleData {
  excerpt?: string;
  imageId?: string | null;
  body: string;
  author?: string;
  category: (typeof ARTICLE_CATEGORIES)[number];
  publishDate?: string | null;
  destinationCode?: string | null;
  seo?: SeoFields;
}
export interface FeatureData {
  description?: string;
  icon: FeatureIcon;
}
export interface FaqItem {
  q: string;
  a: string;
}
export interface PageData {
  body: string;
  imageId?: string | null;
  faqItems?: FaqItem[];
  seo?: SeoFields;
}
export interface PromotionData {
  description?: string;
  imageId?: string | null;
  ctaLabel?: string;
  ctaHref?: string;
  placement: PromotionPlacement;
  priority?: number;
  /** Required when the copy implies a discount: confirms real pricing supports it. */
  pricingClaimConfirmed?: boolean;
}
export interface NavItem {
  id: string;
  label: string;
  kind: 'internal' | 'page' | 'external';
  href: string;
  enabled: boolean;
  newTab?: boolean;
  children?: NavItem[];
}
export interface NavigationData {
  items: NavItem[];
}
export interface FooterLink {
  label: string;
  href: string;
}
export interface FooterData {
  description?: string;
  companyName?: string;
  address?: string;
  registration?: string;
  contact: { phoneDisplay?: string; phoneHref?: string; mobileDisplay?: string; email?: string; hours?: string };
  columns: { title: string; links: FooterLink[] }[];
  legalLinks: FooterLink[];
  social: { platform: string; url: string }[];
  copyright?: string;
  paymentMethods: { name: string; imageId?: string | null }[];
}

export interface CmsTypeData {
  homepage: HomepageData;
  hero: HeroData;
  banner: BannerData;
  destination: DestinationData;
  route: RouteData;
  article: ArticleData;
  feature: FeatureData;
  page: PageData;
  promotion: PromotionData;
  navigation: NavigationData;
  footer: FooterData;
}

/** Resolved image as served to the customer app. */
export interface CmsImage {
  id: string;
  url: string;
  srcset: string;
  width: number | null;
  height: number | null;
  alt: string;
}

/** Public item: published data with `…ImageId` fields resolved to `…Image`. */
export interface PublicEntry<T extends CmsType = CmsType> {
  id: string;
  type: T;
  slug: string | null;
  title: string;
  displayOrder: number;
  publishedAt: string | null;
  updatedAt: string;
  startsAt: string | null;
  endsAt: string | null;
  data: CmsTypeData[T] & Record<string, any>;
}

export interface CmsSiteSettings {
  siteName: string;
  titleTemplate: string;
  defaultDescription: string;
  defaultOgImageId?: string | null;
  requireApproval: boolean;
  customerSiteUrl: string;
}

export const DEFAULT_SITE_SETTINGS: CmsSiteSettings = {
  siteName: 'eYatra',
  titleTemplate: '%s · eYatra',
  defaultDescription: 'Book domestic flights across Nepal with live airline fares, every tax shown up front, and e-tickets in minutes.',
  defaultOgImageId: null,
  requireApproval: true,
  customerSiteUrl: 'http://localhost:5173',
};

export interface PublicSite {
  navigation: NavItem[];
  footer: FooterData | null;
  settings: Pick<CmsSiteSettings, 'siteName' | 'titleTemplate' | 'defaultDescription'> & { defaultOgImage: CmsImage | null };
  announcements: PublicEntry<'promotion'>[];
  preview: boolean;
}

export interface PublicHomepage {
  layout: HomepageData;
  hero: PublicEntry<'hero'> | null;
  banners: PublicEntry<'banner'>[];
  destinations: PublicEntry<'destination'>[];
  routes: PublicEntry<'route'>[];
  articles: PublicEntry<'article'>[];
  features: PublicEntry<'feature'>[];
  promotions: PublicEntry<'promotion'>[];
  preview: boolean;
}

/** Sanity limit for rich text bodies (characters of HTML). */
export const CMS_MAX_HTML = 200_000;
