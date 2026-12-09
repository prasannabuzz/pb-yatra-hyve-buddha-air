/**
 * Booking lifecycle, adapted to the documented Buddha Air flow:
 * search → reserve (hold) → [eYatra payment] → issue_ticket.
 * See docs/booking-workflow.md.
 */
export const BOOKING_STATUSES = [
  'PASSENGER_DETAILS_SUBMITTED',
  'RESERVATION_PENDING',
  'RESERVED',
  'PAYMENT_PENDING',
  'PAYMENT_SUCCESS',
  'PAYMENT_FAILED',
  'TICKET_ISSUANCE_PENDING',
  'TICKETED',
  'TICKETING_FAILED',
  'CANCELLATION_REQUESTED',
  'CANCELLED',
  'EXPIRED',
  'FAILED',
  'REFUND_PENDING',
  'REFUNDED',
] as const;

export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const BOOKING_TRANSITIONS: Record<BookingStatus, readonly BookingStatus[]> = {
  PASSENGER_DETAILS_SUBMITTED: ['RESERVATION_PENDING', 'CANCELLED', 'FAILED'],
  // Back to PASSENGER_DETAILS_SUBMITTED when revalidation finds a fare change.
  RESERVATION_PENDING: ['RESERVED', 'FAILED', 'PASSENGER_DETAILS_SUBMITTED'],
  RESERVED: ['PAYMENT_PENDING', 'EXPIRED', 'CANCELLED'],
  PAYMENT_PENDING: ['PAYMENT_SUCCESS', 'PAYMENT_FAILED', 'EXPIRED'],
  // PAYMENT_FAILED → PAYMENT_SUCCESS: an earlier attempt verified late by the gateway.
  PAYMENT_FAILED: ['PAYMENT_PENDING', 'PAYMENT_SUCCESS', 'EXPIRED', 'CANCELLED'],
  PAYMENT_SUCCESS: ['TICKET_ISSUANCE_PENDING'],
  TICKET_ISSUANCE_PENDING: ['TICKETED', 'TICKETING_FAILED'],
  TICKETED: ['CANCELLATION_REQUESTED'],
  TICKETING_FAILED: ['TICKET_ISSUANCE_PENDING', 'TICKETED', 'REFUND_PENDING'],
  CANCELLATION_REQUESTED: ['CANCELLED', 'TICKETED'],
  CANCELLED: ['REFUND_PENDING'],
  // A late payment for an expired hold must still be refunded.
  EXPIRED: ['PAYMENT_SUCCESS', 'REFUND_PENDING'],
  FAILED: [],
  REFUND_PENDING: ['REFUNDED'],
  REFUNDED: [],
};

export function canTransition(from: BookingStatus, to: BookingStatus): boolean {
  return BOOKING_TRANSITIONS[from].includes(to);
}

/** Customer-facing grouping used by the UI. */
export type BookingStage = 'selected' | 'reserved' | 'paid' | 'ticketed' | 'closed' | 'attention';

export function bookingStage(status: BookingStatus): BookingStage {
  switch (status) {
    case 'PASSENGER_DETAILS_SUBMITTED':
    case 'RESERVATION_PENDING':
      return 'selected';
    case 'RESERVED':
    case 'PAYMENT_PENDING':
    case 'PAYMENT_FAILED':
      return 'reserved';
    case 'PAYMENT_SUCCESS':
    case 'TICKET_ISSUANCE_PENDING':
      return 'paid';
    case 'TICKETED':
    case 'CANCELLATION_REQUESTED':
      return 'ticketed';
    case 'TICKETING_FAILED':
    case 'REFUND_PENDING':
      return 'attention';
    default:
      return 'closed';
  }
}

export const STATUS_LABELS: Record<BookingStatus, string> = {
  PASSENGER_DETAILS_SUBMITTED: 'Details submitted',
  RESERVATION_PENDING: 'Reserving seat',
  RESERVED: 'Seat on hold — awaiting payment',
  PAYMENT_PENDING: 'Payment in progress',
  PAYMENT_SUCCESS: 'Paid — issuing ticket',
  PAYMENT_FAILED: 'Payment failed',
  TICKET_ISSUANCE_PENDING: 'Paid — ticket being issued',
  TICKETED: 'Ticket issued',
  TICKETING_FAILED: 'Ticketing problem — our team is on it',
  CANCELLATION_REQUESTED: 'Cancellation requested',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Hold expired',
  FAILED: 'Booking failed',
  REFUND_PENDING: 'Refund in progress',
  REFUNDED: 'Refunded',
};

export const PAYMENT_STATUSES = ['PENDING', 'SUCCESS', 'FAILED', 'CANCELLED', 'REFUNDED'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const ADMIN_ROLES = ['SUPER_ADMIN', 'OPERATIONS', 'FINANCE', 'SUPPORT'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];
