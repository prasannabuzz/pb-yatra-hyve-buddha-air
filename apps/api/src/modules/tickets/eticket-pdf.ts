import PDFDocument from 'pdfkit';
import type { BookingSummary } from '@eyatra/shared';

const BRAND = '#0B5D5B';
const INK = '#1C2430';
const MUTED = '#5B6676';

const fmtDate = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
const npr = (n: number) => `NPR ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Printable e-ticket generated ONLY from airline-confirmed booking data (status TICKETED). */
export function renderETicket(b: BookingSummary): Promise<Buffer> {
  if (b.status !== 'TICKETED' && b.status !== 'CANCELLATION_REQUESTED') {
    return Promise.reject(new Error('E-ticket is only available for ticketed bookings'));
  }
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `eYatra e-ticket ${b.reference}` } });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header
    doc.rect(0, 0, doc.page.width, 92).fill(BRAND);
    doc.fill('#FFFFFF').font('Helvetica-Bold').fontSize(24).text('eYatra', 48, 30);
    doc.font('Helvetica').fontSize(10).text('Electronic Ticket / Itinerary Receipt', 48, 60);
    doc.font('Helvetica-Bold').fontSize(10).text(`Booking ${b.reference}`, 340, 34, { width: 207, align: 'right' });
    doc.font('Helvetica-Bold').fontSize(16).text(`PNR ${b.pnr ?? '—'}`, 340, 50, { width: 207, align: 'right' });

    doc.fill(INK).moveDown(4);
    let y = 120;
    doc.font('Helvetica-Bold').fontSize(11).fill(BRAND).text('STATUS: TICKET ISSUED', 48, y);
    y += 26;

    // Flights
    doc.fill(INK).font('Helvetica-Bold').fontSize(13).text('Flights', 48, y);
    y += 20;
    for (const s of b.segments) {
      doc.roundedRect(48, y, 499, 70, 6).lineWidth(0.8).stroke('#D5DCE4');
      doc.font('Helvetica-Bold').fontSize(18).fill(INK).text(s.origin, 64, y + 14);
      doc.font('Helvetica').fontSize(10).fill(MUTED).text(s.departureTime ?? '--:--', 64, y + 40);
      doc.font('Helvetica').fontSize(10).fill(MUTED).text('→', 140, y + 18);
      doc.font('Helvetica-Bold').fontSize(18).fill(INK).text(s.destination, 170, y + 14);
      doc.font('Helvetica').fontSize(10).fill(MUTED).text(s.arrivalTime ?? '--:--', 170, y + 40);
      doc.font('Helvetica-Bold').fontSize(11).fill(INK).text(`${s.airlineName} ${s.flightNumber}`, 290, y + 14, { width: 240, align: 'right' });
      doc.font('Helvetica').fontSize(10).fill(MUTED).text(fmtDate(s.departureDate), 290, y + 32, { width: 240, align: 'right' });
      doc.text(`${s.direction === 'OUTBOUND' ? 'Departure' : 'Return'}${s.fareClass ? ` · Class ${s.fareClass}` : ''}`, 290, y + 46, { width: 240, align: 'right' });
      y += 82;
    }

    // Passengers
    y += 6;
    doc.fill(INK).font('Helvetica-Bold').fontSize(13).text('Passengers', 48, y);
    y += 20;
    doc.font('Helvetica-Bold').fontSize(9).fill(MUTED);
    doc.text('NAME', 48, y).text('TYPE', 260, y).text('TICKET NUMBER(S)', 330, y);
    y += 14;
    doc.font('Helvetica').fontSize(10).fill(INK);
    for (const p of b.passengers) {
      const tickets = p.tickets.map((t) => t.ticketNumber ?? `PNR ${b.pnr}`).join(', ') || '—';
      doc.text(`${p.title} ${p.firstName} ${p.lastName}`, 48, y, { width: 200 });
      doc.text(p.paxType, 260, y);
      doc.text(tickets, 330, y, { width: 217 });
      y += 18;
    }

    // Fare
    y += 12;
    doc.font('Helvetica-Bold').fontSize(13).text('Fare summary', 48, y);
    y += 20;
    doc.font('Helvetica').fontSize(10);
    for (const f of b.fareBreakdown) {
      doc.text(`${f.paxType} × ${f.count}`, 48, y).text(npr(f.totalPerPax * f.count), 347, y, { width: 200, align: 'right' });
      y += 14;
      doc.fill(MUTED).fontSize(8).text(
        `Fare ${npr(f.fareCharge)} · Surcharge ${npr(f.surcharge)}${f.commission ? ` · Discount −${npr(f.commission)}` : ''} · VAT ${npr(f.vat)}${f.gst ? ` · GST ${npr(f.gst)}` : ''} · PSC ${npr(f.psc)}${f.serviceFee ? ` · Service fee ${npr(f.serviceFee)}` : ''} (per passenger)`,
        48,
        y,
        { width: 499 },
      );
      doc.fill(INK).fontSize(10);
      y += 20;
    }
    doc.font('Helvetica-Bold').text('Total paid', 48, y).text(npr(b.totalAmount), 347, y, { width: 200, align: 'right' });
    y += 30;

    doc.font('Helvetica-Bold').fontSize(10).text('Contact', 48, y);
    doc.font('Helvetica').fontSize(10).fill(MUTED).text(`${b.contact.name} · ${b.contact.phone} · ${b.contact.email}`, 48, y + 14);
    y += 44;

    doc.fill(MUTED).fontSize(8).text(
      'Please report at the airport check-in counter at least 1 hour before domestic departure with a valid photo ID. ' +
        'Flight schedules are subject to change by the airline; check flight status before travel. ' +
        'Cancellations and refunds are subject to airline fare rules and are processed by eYatra support.',
      48,
      y,
      { width: 499 },
    );
    doc.text(`Generated ${new Date().toISOString().replace('T', ' ').slice(0, 16)} UTC`, 48, doc.page.height - 60, { width: 499, align: 'center' });
    doc.end();
  });
}
