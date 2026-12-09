import { and, eq } from 'drizzle-orm';
import type { AppContext } from '../../context';
import { db, schema } from '../../db/client';
import { logger } from '../../core/logger';
import { getBookingById, toSummary } from '../bookings/booking-view';
import { renderETicket } from '../tickets/eticket-pdf';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

async function alreadySent(bookingId: string, template: string) {
  const r = await db()
    .select({ id: schema.notifications.id })
    .from(schema.notifications)
    .where(and(eq(schema.notifications.bookingId, bookingId), eq(schema.notifications.template, template), eq(schema.notifications.status, 'SENT')));
  return r.length > 0;
}

export async function sendTicketEmail(ctx: AppContext, bookingId: string): Promise<void> {
  const template = 'TICKET_ISSUED';
  if (await alreadySent(bookingId, template)) return;
  const b = await toSummary(ctx, await getBookingById(bookingId));
  if (!ctx.mailer.isConfigured()) {
    await db().insert(schema.notifications).values({ bookingId, channel: 'EMAIL', template, recipient: b.contact.email, status: 'NOT_CONFIGURED' });
    logger.warn({ bookingId }, 'SMTP not configured — ticket email not sent');
    return;
  }
  const pdf = await renderETicket(b);
  const lines = b.segments.map((s) => `${s.airlineName} ${s.flightNumber}: ${s.origin} → ${s.destination}, ${s.departureDate} ${s.departureTime ?? ''}`);
  try {
    await ctx.mailer.send({
      to: b.contact.email,
      subject: `Your eYatra e-ticket — PNR ${b.pnr} (${b.reference})`,
      text: `Namaste ${b.contact.name},\n\nYour ticket is issued.\nPNR: ${b.pnr}\nBooking: ${b.reference}\n\n${lines.join('\n')}\n\nYour e-ticket is attached.\n\n— eYatra`,
      html: `<p>Namaste ${esc(b.contact.name)},</p><p>Your ticket is issued.</p><p><b>PNR:</b> ${esc(b.pnr ?? '')}<br/><b>Booking:</b> ${esc(b.reference)}</p><ul>${lines
        .map((l) => `<li>${esc(l)}</li>`)
        .join('')}</ul><p>Your e-ticket is attached. You can also download it any time from <a href="${ctx.env.PUBLIC_WEB_URL}/manage">Manage booking</a>.</p><p>— eYatra</p>`,
      attachments: [{ filename: `eYatra-${b.reference}.pdf`, content: pdf, contentType: 'application/pdf' }],
    });
    await db().insert(schema.notifications).values({ bookingId, channel: 'EMAIL', template, recipient: b.contact.email, status: 'SENT' }).onConflictDoNothing();
  } catch (e) {
    await db().insert(schema.notifications).values({ bookingId, channel: 'EMAIL', template, recipient: b.contact.email, status: 'FAILED', error: (e as Error).message });
    throw e;
  }
}
