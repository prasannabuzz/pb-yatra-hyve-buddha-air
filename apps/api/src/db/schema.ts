import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();
const money = (name: string) => numeric(name, { precision: 12, scale: 2, mode: 'number' });

// ---------------------------------------------------------------- identity

/** Customer accounts (optional — guests can book too). */
export const users = pgTable('users', {
  id: id(),
  email: varchar('email', { length: 254 }).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  fullName: varchar('full_name', { length: 120 }).notNull(),
  phone: varchar('phone', { length: 20 }),
  isActive: boolean('is_active').notNull().default(true),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** One-time codes for customer password reset. Only a hash of the code is stored. */
export const passwordResets = pgTable(
  'password_resets',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('password_resets_user_idx').on(t.userId, t.createdAt)],
);

export const adminUsers = pgTable('admin_users', {
  id: id(),
  email: varchar('email', { length: 254 }).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  fullName: varchar('full_name', { length: 120 }).notNull(),
  role: varchar('role', { length: 20 }).notNull(), // AdminRole
  isActive: boolean('is_active').notNull().default(true),
  failedLogins: integer('failed_logins').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------- reference data

export const airlines = pgTable('airlines', {
  code: varchar('code', { length: 3 }).primaryKey(), // IATA
  name: varchar('name', { length: 100 }).notNull(),
  providerCode: varchar('provider_code', { length: 40 }).notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAt(),
});

/** Airports synced from provider sector lists — reference data, not inventory. */
export const airports = pgTable(
  'airports',
  {
    code: varchar('code', { length: 4 }).primaryKey(),
    name: varchar('name', { length: 120 }).notNull(),
    city: varchar('city', { length: 120 }),
    country: varchar('country', { length: 2 }),
    providers: text('providers').array().notNull().default(sql`'{}'::text[]`),
    isActive: boolean('is_active').notNull().default(true),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('airports_name_idx').on(t.name)],
);

// ---------------------------------------------------------------- search

/** Search log (analytics / monitoring). */
export const flightSearches = pgTable(
  'flight_searches',
  {
    id: id(),
    userId: uuid('user_id').references(() => users.id),
    origin: varchar('origin', { length: 4 }).notNull(),
    destination: varchar('destination', { length: 4 }).notNull(),
    departureDate: date('departure_date').notNull(),
    returnDate: date('return_date'),
    tripType: varchar('trip_type', { length: 12 }).notNull(),
    nationality: varchar('nationality', { length: 2 }).notNull(),
    adults: integer('adults').notNull(),
    children: integer('children').notNull(),
    resultCount: integer('result_count').notNull().default(0),
    errorCode: varchar('error_code', { length: 40 }),
    durationMs: integer('duration_ms'),
    createdAt: createdAt(),
  },
  (t) => [index('flight_searches_created_idx').on(t.createdAt)],
);

/** Short-lived offer cache so the server — not the browser — owns prices. Purged after expiry. */
export const searchOffers = pgTable(
  'search_offers',
  {
    id: id(),
    searchId: uuid('search_id')
      .notNull()
      .references(() => flightSearches.id, { onDelete: 'cascade' }),
    provider: varchar('provider', { length: 40 }).notNull(),
    providerOfferId: text('provider_offer_id').notNull(), // e.g. Buddha Air flight_search_id
    direction: varchar('direction', { length: 10 }).notNull(),
    offer: jsonb('offer').notNull(), // PricedOffer + normalized provider offer
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('search_offers_expires_idx').on(t.expiresAt), index('search_offers_search_idx').on(t.searchId)],
);

// ---------------------------------------------------------------- bookings

export const bookings = pgTable(
  'bookings',
  {
    id: id(),
    reference: varchar('reference', { length: 12 }).notNull().unique(), // EYxxxxxx
    idempotencyKey: varchar('idempotency_key', { length: 80 }).notNull().unique(),
    userId: uuid('user_id').references(() => users.id),
    provider: varchar('provider', { length: 40 }).notNull(),
    airlineCode: varchar('airline_code', { length: 3 })
      .notNull()
      .references(() => airlines.code),
    /** Our transaction_id sent to the airline at issuance — reconciliation key. */
    providerTransactionId: varchar('provider_transaction_id', { length: 40 }).notNull().unique(),
    status: varchar('status', { length: 32 }).notNull(),
    tripType: varchar('trip_type', { length: 12 }).notNull(),
    nationality: varchar('nationality', { length: 2 }).notNull(),
    adults: integer('adults').notNull(),
    children: integer('children').notNull(),
    contactName: varchar('contact_name', { length: 120 }).notNull(),
    contactEmail: varchar('contact_email', { length: 254 }).notNull(),
    contactPhone: varchar('contact_phone', { length: 20 }).notNull(),
    currency: varchar('currency', { length: 3 }).notNull().default('NPR'),
    netFareTotal: money('net_fare_total').notNull(), // owed to airline
    serviceFeeTotal: money('service_fee_total').notNull(),
    totalAmount: money('total_amount').notNull(), // charged to customer
    fareBreakdown: jsonb('fare_breakdown').notNull(),
    pnr: varchar('pnr', { length: 20 }),
    holdExpiresAt: timestamp('hold_expires_at', { withTimezone: true }),
    ticketingAttempts: integer('ticketing_attempts').notNull().default(0),
    reconcileAttempts: integer('reconcile_attempts').notNull().default(0),
    lastError: text('last_error'),
    version: integer('version').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('bookings_status_idx').on(t.status),
    index('bookings_created_idx').on(t.createdAt),
    index('bookings_pnr_idx').on(t.pnr),
    index('bookings_email_idx').on(t.contactEmail),
    index('bookings_user_idx').on(t.userId),
  ],
);

export const bookingSegments = pgTable(
  'booking_segments',
  {
    id: id(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    direction: varchar('direction', { length: 10 }).notNull(),
    providerOfferId: text('provider_offer_id').notNull(), // current flight_search_id (refreshed on revalidation)
    airlineCode: varchar('airline_code', { length: 3 }).notNull(),
    airlineName: varchar('airline_name', { length: 100 }).notNull(),
    flightNumber: varchar('flight_number', { length: 12 }).notNull(),
    origin: varchar('origin', { length: 4 }).notNull(),
    destination: varchar('destination', { length: 4 }).notNull(),
    departureDate: date('departure_date').notNull(),
    departureTime: varchar('departure_time', { length: 5 }),
    arrivalTime: varchar('arrival_time', { length: 5 }),
    fareClass: varchar('fare_class', { length: 20 }),
    offerSnapshot: jsonb('offer_snapshot').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('booking_segments_booking_idx').on(t.bookingId), index('booking_segments_date_idx').on(t.departureDate)],
);

export const bookingPassengers = pgTable(
  'booking_passengers',
  {
    id: id(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    paxType: varchar('pax_type', { length: 6 }).notNull(),
    title: varchar('title', { length: 6 }).notNull(),
    firstName: varchar('first_name', { length: 60 }).notNull(),
    lastName: varchar('last_name', { length: 60 }).notNull(),
    gender: varchar('gender', { length: 6 }).notNull(),
    nationality: varchar('nationality', { length: 2 }).notNull(),
    dateOfBirth: date('date_of_birth'),
    royalClubCardNumber: varchar('royal_club_card_number', { length: 30 }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('booking_passengers_pos_uq').on(t.bookingId, t.position),
    index('booking_passengers_name_idx').on(t.lastName, t.firstName),
  ],
);

export const reservations = pgTable(
  'reservations',
  {
    id: id(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    provider: varchar('provider', { length: 40 }).notNull(),
    status: varchar('status', { length: 20 }).notNull(), // HELD | EXPIRED | CONSUMED | FAILED
    providerReference: varchar('provider_reference', { length: 60 }),
    pnr: varchar('pnr', { length: 20 }),
    holdExpiresAt: timestamp('hold_expires_at', { withTimezone: true }),
    expirySource: varchar('expiry_source', { length: 12 }), // provider | configured
    createdAt: createdAt(),
  },
  (t) => [index('reservations_booking_idx').on(t.bookingId)],
);

export const bookingStatusHistory = pgTable(
  'booking_status_history',
  {
    id: id(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    fromStatus: varchar('from_status', { length: 32 }),
    toStatus: varchar('to_status', { length: 32 }).notNull(),
    actorType: varchar('actor_type', { length: 10 }).notNull(), // customer | admin | system
    actorId: varchar('actor_id', { length: 60 }),
    reason: text('reason'),
    createdAt: createdAt(),
  },
  (t) => [index('booking_status_history_booking_idx').on(t.bookingId, t.createdAt)],
);

// ---------------------------------------------------------------- payments

export const payments = pgTable(
  'payments',
  {
    id: id(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id),
    gateway: varchar('gateway', { length: 20 }).notNull(),
    /** Our unique reference sent to gateway (eSewa transaction_uuid / Khalti purchase_order_id). */
    merchantReference: varchar('merchant_reference', { length: 60 }).notNull().unique(),
    /** Gateway's reference (eSewa ref_id / Khalti pidx). */
    gatewayReference: varchar('gateway_reference', { length: 100 }),
    status: varchar('status', { length: 12 }).notNull(),
    amount: money('amount').notNull(),
    verifiedAmount: money('verified_amount'),
    currency: varchar('currency', { length: 3 }).notNull().default('NPR'),
    failureReason: text('failure_reason'),
    verificationAttempts: integer('verification_attempts').notNull().default(0),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('payments_booking_idx').on(t.bookingId),
    index('payments_status_idx').on(t.status, t.createdAt),
    uniqueIndex('payments_gateway_ref_uq').on(t.gateway, t.gatewayReference),
    // At most one pending and one successful payment per booking.
    uniqueIndex('payments_one_pending_uq').on(t.bookingId).where(sql`status = 'PENDING'`),
    uniqueIndex('payments_one_success_uq').on(t.bookingId).where(sql`status = 'SUCCESS'`),
  ],
);

/**
 * Admin-managed payment gateway configuration (one row per gateway). Non-secret values live in `config`
 * ({common, sandbox, production}); secrets live encrypted in `secrets` ({sandbox, production}).
 * Secrets are never returned by any API — only whether they are set.
 */
export const paymentGatewaySettings = pgTable('payment_gateway_settings', {
  code: varchar('code', { length: 20 }).primaryKey(),
  enabled: boolean('enabled').notNull().default(false),
  environment: varchar('environment', { length: 12 }).notNull().default('sandbox'),
  config: jsonb('config').notNull().default({}),
  secrets: jsonb('secrets').notNull().default({}),
  updatedBy: varchar('updated_by', { length: 60 }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const paymentEvents = pgTable(
  'payment_events',
  {
    id: id(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'cascade' }),
    type: varchar('type', { length: 30 }).notNull(), // INITIATED | CALLBACK | VERIFIED | VERIFY_FAILED | RECONCILED
    payload: jsonb('payload'),
    createdAt: createdAt(),
  },
  (t) => [index('payment_events_payment_idx').on(t.paymentId)],
);

// ---------------------------------------------------------------- tickets / after-sales

export const tickets = pgTable(
  'tickets',
  {
    id: id(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    passengerId: uuid('passenger_id')
      .notNull()
      .references(() => bookingPassengers.id, { onDelete: 'cascade' }),
    segmentId: uuid('segment_id')
      .notNull()
      .references(() => bookingSegments.id, { onDelete: 'cascade' }),
    ticketNumber: varchar('ticket_number', { length: 30 }),
    pnr: varchar('pnr', { length: 20 }),
    status: varchar('status', { length: 12 }).notNull(), // ISSUED | VOID | REFUNDED
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('tickets_pax_seg_uq').on(t.bookingId, t.passengerId, t.segmentId),
    index('tickets_number_idx').on(t.ticketNumber),
  ],
);

export const cancellations = pgTable(
  'cancellations',
  {
    id: id(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id),
    status: varchar('status', { length: 12 }).notNull(), // REQUESTED | APPROVED | REJECTED
    reason: text('reason'),
    requestedBy: varchar('requested_by', { length: 10 }).notNull(),
    resolutionNote: text('resolution_note'),
    resolvedBy: uuid('resolved_by').references(() => adminUsers.id),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('cancellations_booking_idx').on(t.bookingId),
    uniqueIndex('cancellations_one_open_uq').on(t.bookingId).where(sql`status = 'REQUESTED'`),
  ],
);

export const refunds = pgTable(
  'refunds',
  {
    id: id(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id),
    paymentId: uuid('payment_id').references(() => payments.id),
    status: varchar('status', { length: 12 }).notNull(), // PENDING | PROCESSED | REJECTED
    amount: money('amount').notNull(),
    reason: text('reason'),
    gatewayReference: varchar('gateway_reference', { length: 100 }),
    processedBy: uuid('processed_by').references(() => adminUsers.id),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('refunds_booking_idx').on(t.bookingId)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: id(),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'cascade' }),
    channel: varchar('channel', { length: 10 }).notNull(), // EMAIL | SMS
    template: varchar('template', { length: 40 }).notNull(),
    recipient: varchar('recipient', { length: 254 }).notNull(),
    status: varchar('status', { length: 16 }).notNull(), // SENT | FAILED | NOT_CONFIGURED
    error: text('error'),
    createdAt: createdAt(),
  },
  (t) => [
    index('notifications_booking_idx').on(t.bookingId),
    uniqueIndex('notifications_once_uq').on(t.bookingId, t.template).where(sql`status = 'SENT'`),
  ],
);

// ---------------------------------------------------------------- monitoring / audit

/** Every outbound call to an airline or payment gateway, with masked payloads. */
export const apiTransactions = pgTable(
  'api_transactions',
  {
    id: id(),
    provider: varchar('provider', { length: 40 }).notNull(),
    operation: varchar('operation', { length: 40 }).notNull(),
    bookingId: uuid('booking_id'),
    method: varchar('method', { length: 8 }).notNull(),
    url: text('url').notNull(),
    requestBody: jsonb('request_body'),
    responseStatus: integer('response_status'),
    responseBody: jsonb('response_body'),
    durationMs: integer('duration_ms'),
    outcome: varchar('outcome', { length: 20 }).notNull(), // SUCCESS | HTTP_ERROR | TIMEOUT | NETWORK_ERROR | INVALID_RESPONSE | AUTH_FAILED
    errorMessage: text('error_message'),
    createdAt: createdAt(),
  },
  (t) => [
    index('api_tx_created_idx').on(t.createdAt),
    index('api_tx_outcome_idx').on(t.outcome, t.createdAt),
    index('api_tx_booking_idx').on(t.bookingId),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    actorType: varchar('actor_type', { length: 10 }).notNull(),
    actorId: varchar('actor_id', { length: 60 }),
    action: varchar('action', { length: 60 }).notNull(),
    entityType: varchar('entity_type', { length: 40 }),
    entityId: varchar('entity_id', { length: 60 }),
    metadata: jsonb('metadata'),
    ip: varchar('ip', { length: 64 }),
    createdAt: createdAt(),
  },
  (t) => [index('audit_logs_created_idx').on(t.createdAt), index('audit_logs_entity_idx').on(t.entityType, t.entityId)],
);

// ---------------------------------------------------------------- CMS (customer-facing website content)

/** CMS staff. Separate from operations admins: separate login, cookie and permissions. */
export const cmsUsers = pgTable('cms_users', {
  id: id(),
  email: varchar('email', { length: 254 }).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  fullName: varchar('full_name', { length: 120 }).notNull(),
  role: varchar('role', { length: 24 }).notNull(), // CmsRole
  isActive: boolean('is_active').notNull().default(true),
  failedLogins: integer('failed_logins').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * Every content item (banner, page, article, …) is one row. `data` is the working
 * copy editors change; `published_data` is the snapshot the public API serves.
 */
export const cmsEntries = pgTable(
  'cms_entries',
  {
    id: id(),
    type: varchar('type', { length: 20 }).notNull(), // CmsType
    slug: varchar('slug', { length: 120 }),
    title: varchar('title', { length: 200 }).notNull(),
    status: varchar('status', { length: 12 }).notNull(), // CmsStatus
    data: jsonb('data').notNull(),
    publishedData: jsonb('published_data'),
    publishedTitle: varchar('published_title', { length: 200 }),
    publishedSlug: varchar('published_slug', { length: 120 }),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    publishedBy: uuid('published_by').references(() => cmsUsers.id),
    /** When a SCHEDULED entry goes live. */
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
    /** Display window (banners, promotions). Outside it the live copy is hidden. */
    startsAt: timestamp('starts_at', { withTimezone: true }),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    displayOrder: integer('display_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    reviewNote: text('review_note'),
    assignedTo: uuid('assigned_to').references(() => cmsUsers.id),
    createdBy: uuid('created_by').references(() => cmsUsers.id),
    updatedBy: uuid('updated_by').references(() => cmsUsers.id),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('cms_entries_type_idx').on(t.type, t.displayOrder),
    index('cms_entries_status_idx').on(t.status),
    index('cms_entries_scheduled_idx').on(t.scheduledAt),
    uniqueIndex('cms_entries_slug_uq').on(t.type, t.slug).where(sql`deleted_at IS NULL AND slug IS NOT NULL`),
    uniqueIndex('cms_entries_published_slug_uq').on(t.type, t.publishedSlug).where(sql`deleted_at IS NULL AND published_slug IS NOT NULL`),
  ],
);

/** Immutable history: one row per save or workflow transition. */
export const cmsEntryVersions = pgTable(
  'cms_entry_versions',
  {
    id: id(),
    entryId: uuid('entry_id')
      .notNull()
      .references(() => cmsEntries.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    action: varchar('action', { length: 20 }).notNull(), // CREATE | SAVE | SUBMIT | APPROVE | REJECT | PUBLISH | SCHEDULE | UNPUBLISH | ARCHIVE | RESTORE
    status: varchar('status', { length: 12 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    slug: varchar('slug', { length: 120 }),
    data: jsonb('data').notNull(),
    note: text('note'),
    actorId: uuid('actor_id').references(() => cmsUsers.id),
    createdAt: createdAt(),
  },
  (t) => [index('cms_entry_versions_entry_idx').on(t.entryId, t.createdAt)],
);

/** Uploaded media. Bytes live in object/disk storage, never in the database. */
export const cmsMedia = pgTable(
  'cms_media',
  {
    id: id(),
    storageKey: varchar('storage_key', { length: 200 }).notNull().unique(),
    originalName: varchar('original_name', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 60 }).notNull(),
    size: integer('size').notNull(),
    width: integer('width'),
    height: integer('height'),
    alt: varchar('alt', { length: 300 }).notNull().default(''),
    folder: varchar('folder', { length: 40 }).notNull().default('general'), // general | banners | destinations | articles | logos
    variants: jsonb('variants').notNull().default(sql`'[]'::jsonb`), // [{ width, key, size }]
    uploadedBy: uuid('uploaded_by').references(() => cmsUsers.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [index('cms_media_created_idx').on(t.createdAt)],
);

/** Key/value CMS configuration (site settings, permission matrix). */
export const cmsSettings = pgTable('cms_settings', {
  key: varchar('key', { length: 40 }).primaryKey(),
  value: jsonb('value').notNull(),
  updatedBy: uuid('updated_by').references(() => cmsUsers.id),
  updatedAt: updatedAt(),
});
