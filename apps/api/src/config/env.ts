import { z } from 'zod';

const bool = (def: boolean) =>
  z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => (v === undefined ? def : v === 'true' || v === '1'));

const csv = z
  .string()
  .optional()
  .transform((v) =>
    (v ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  LOG_LEVEL: z.string().default('info'),

  /** postgres://… in production. Unset (or pglite:<dir>, pglite:memory) uses embedded PGlite. */
  DATABASE_URL: z.string().optional(),

  PUBLIC_WEB_URL: z.string().url().default('http://localhost:5173'),
  PUBLIC_ADMIN_URL: z.string().url().default('http://localhost:5174'),
  /** Origin of the CMS app (served under /cms). */
  PUBLIC_CMS_URL: z.string().url().default('http://localhost:5175'),
  /** Public URL of this API — used for payment gateway callbacks. */
  PUBLIC_API_URL: z.string().url().default('http://localhost:4000'),
  CORS_ORIGINS: csv,
  TRUST_PROXY: bool(false),
  /** Rate limiting is always on in production; can be disabled for automated tests. */
  RATE_LIMIT_ENABLED: bool(true),

  JWT_SECRET: z.string().min(16).default('dev-only-insecure-jwt-secret-change-me'),
  ADMIN_JWT_SECRET: z.string().min(16).default('dev-only-insecure-admin-secret-change-me'),
  COOKIE_SECURE: bool(false),
  /** Signs CMS sessions and preview tokens. Separate from admin so the two logins never overlap. */
  CMS_JWT_SECRET: z.string().min(16).default('dev-only-insecure-cms-secret-change-me'),

  // ---------- CMS ----------
  /** Local directory for uploaded media (use a mounted volume in production). */
  MEDIA_STORAGE_DIR: z.string().default('.data/media'),
  MEDIA_MAX_UPLOAD_MB: z.coerce.number().positive().max(50).default(10),
  /** Seconds public CMS responses may be cached (in-process and by browsers). */
  CMS_CACHE_SECONDS: z.coerce.number().int().min(0).max(3600).default(30),
  /** Insert the launch content (what the site showed before the CMS) on first boot. */
  CMS_SEED_CONTENT: bool(true),
  CMS_BOOTSTRAP_EMAIL: z.string().email().optional(),
  CMS_BOOTSTRAP_PASSWORD: z.string().min(12).optional(),

  // ---------- Buddha Air ----------
  BUDDHA_AIR_ENABLED: bool(true),
  BUDDHA_AIR_ENV: z.enum(['sandbox', 'production', 'stub']).default('sandbox'),
  BUDDHA_AIR_BASE_URL: z.string().url().optional(),
  BUDDHA_AIR_USERNAME: z.string().optional(),
  BUDDHA_AIR_PASSWORD: z.string().optional(),
  BUDDHA_AIR_AGENCY_ID: z.string().optional(),
  /** Undocumented X-SIGNATURE header — see docs/buddha-air-api-analysis.md §2. */
  BUDDHA_AIR_SIGNING_MODE: z.enum(['none', 'hmac_sha256']).default('none'),
  BUDDHA_AIR_SIGNING_SECRET: z.string().optional(),
  /** What is signed: `body` (raw JSON) or `timestamp_body` (`${ts}${body}`). */
  BUDDHA_AIR_SIGNING_PAYLOAD: z.enum(['body', 'timestamp_body']).default('timestamp_body'),
  BUDDHA_AIR_TIMEOUT_MS: z.coerce.number().int().default(25000),
  BUDDHA_AIR_HOLD_MINUTES: z.coerce.number().int().positive().default(10),
  /** PDF says M/F, Postman example says Male. */
  BUDDHA_AIR_GENDER_FORMAT: z.enum(['word', 'letter']).default('word'),
  BUDDHA_AIR_GST_SECTORS: csv.prefault('VNS-KTM,KTM-VNS,CCU-KTM,KTM-CCU'),
  BUDDHA_AIR_INVOICE_PARTY: z.string().default('eYatra'),
  BUDDHA_AIR_PAN_NO: z.string().optional(),

  // ---------- Pricing ----------
  /** Commission passed to passenger as discount, per pax, NPR. Must be within your Buddha Air cap. */
  FARE_COMMISSION_ADULT_NPR: z.coerce.number().min(0).default(0),
  FARE_COMMISSION_CHILD_NPR: z.coerce.number().min(0).default(0),
  /** eYatra convenience fee per pax on top of Net Fare. */
  PLATFORM_SERVICE_FEE_NPR: z.coerce.number().min(0).default(0),
  /** Same three settings for fares the airline quotes in USD (foreign nationals). Amounts are USD, per pax. */
  FARE_COMMISSION_ADULT_USD: z.coerce.number().min(0).default(0),
  FARE_COMMISSION_CHILD_USD: z.coerce.number().min(0).default(0),
  PLATFORM_SERVICE_FEE_USD: z.coerce.number().min(0).default(0),
  SEARCH_OFFER_TTL_MINUTES: z.coerce.number().int().positive().default(15),
  AIRPORT_CACHE_MINUTES: z.coerce.number().int().positive().default(360),

  // ---------- Payments ----------
  PAYMENT_GATEWAYS: csv.prefault('esewa,khalti'),
  ESEWA_ENV: z.enum(['uat', 'production']).default('uat'),
  ESEWA_PRODUCT_CODE: z.string().optional(),
  ESEWA_SECRET_KEY: z.string().optional(),
  KHALTI_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  KHALTI_SECRET_KEY: z.string().optional(),
  /** Encrypts gateway credentials stored via the admin console. Defaults to a key derived from ADMIN_JWT_SECRET. */
  SETTINGS_ENCRYPTION_KEY: z.string().min(16).optional(),
  FONEPAY_MERCHANT_CODE: z.string().optional(),
  FONEPAY_SECRET_KEY: z.string().optional(),
  /** Local-only simulated gateway. Refused in production. */
  DEV_PAYMENT_GATEWAY_ENABLED: bool(false),

  // ---------- Notifications ----------
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().default('eYatra <no-reply@eyatra.local>'),

  // ---------- Jobs ----------
  JOBS_ENABLED: bool(true),
  JOBS_INTERVAL_SECONDS: z.coerce.number().int().positive().default(60),
  TICKETING_MAX_LOOKUPS: z.coerce.number().int().positive().default(10),

  // ---------- Bootstrap admin (seed) ----------
  ADMIN_BOOTSTRAP_EMAIL: z.string().email().optional(),
  ADMIN_BOOTSTRAP_PASSWORD: z.string().min(12).optional(),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // Treat blank values (`KEY=` in .env files) as unset.
  const cleaned: Record<string, string> = Object.fromEntries(
    Object.entries(source).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[1].trim() !== ''),
  );
  if (cleaned.VERCEL === '1') {
    // The Vercel Neon integration injects its vars with a custom prefix (YATRA_HYVE_*).
    cleaned.DATABASE_URL ??= cleaned.YATRA_HYVE_DATABASE_URL || cleaned.YATRA_HYVE_POSTGRES_URL || '';
    if (!cleaned.DATABASE_URL) delete cleaned.DATABASE_URL;
    cleaned.TRUST_PROXY ??= 'true';
    cleaned.MEDIA_STORAGE_DIR ??= '/tmp/eyatra-media';
    // Previews must call back to their own deployment, not the production domain.
    const vercelHost = cleaned.VERCEL_ENV === 'production' ? cleaned.VERCEL_PROJECT_PRODUCTION_URL || cleaned.VERCEL_URL : cleaned.VERCEL_URL || cleaned.VERCEL_PROJECT_PRODUCTION_URL;
    if (vercelHost) {
      const origin = `https://${vercelHost}`;
      // Web, admin, CMS and API share one origin on Vercel. On previews every deployment has its own URL,
      // so a fixed PUBLIC_* value would send payment callbacks to a different (or protected) deployment.
      const isPreview = cleaned.VERCEL_ENV !== undefined && cleaned.VERCEL_ENV !== 'production';
      for (const k of ['PUBLIC_WEB_URL', 'PUBLIC_ADMIN_URL', 'PUBLIC_CMS_URL', 'PUBLIC_API_URL'] as const) {
        if (isPreview || !cleaned[k]) cleaned[k] = origin;
      }
    }
    if (cleaned.VERCEL_URL) {
      const previewOrigin = `https://${cleaned.VERCEL_URL}`;
      cleaned.CORS_ORIGINS = cleaned.CORS_ORIGINS ? `${cleaned.CORS_ORIGINS},${previewOrigin}` : previewOrigin;
    }
  }
  const parsed = EnvSchema.safeParse(cleaned);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n  ');
    throw new Error(`Invalid configuration:\n  ${issues}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === 'production') {
    const problems: string[] = [];
    if (env.JWT_SECRET.startsWith('dev-only') || env.ADMIN_JWT_SECRET.startsWith('dev-only') || env.CMS_JWT_SECRET.startsWith('dev-only'))
      problems.push('JWT_SECRET / ADMIN_JWT_SECRET / CMS_JWT_SECRET must be set');
    if (env.DEV_PAYMENT_GATEWAY_ENABLED) problems.push('DEV_PAYMENT_GATEWAY_ENABLED must be false');
    if (env.BUDDHA_AIR_ENV === 'stub') problems.push('BUDDHA_AIR_ENV=stub is not allowed');
    if (!env.DATABASE_URL?.startsWith('postgres')) problems.push('DATABASE_URL must be a postgres:// URL');
    if (!env.COOKIE_SECURE) problems.push('COOKIE_SECURE must be true');
    if (!env.RATE_LIMIT_ENABLED) problems.push('RATE_LIMIT_ENABLED must be true');
    if (problems.length) throw new Error(`Unsafe production configuration:\n  ${problems.join('\n  ')}`);
  }
  return env;
}

let cached: Env | null = null;
export function env(): Env {
  if (!cached) cached = loadEnv();
  return cached;
}
/** Tests only. */
export function setEnv(e: Env) {
  cached = e;
}
