/**
 * Launch content: exactly what the customer site showed when it was hardcoded.
 * The API seeds it as published CMS entries on first boot; the customer app uses
 * it only as an offline fallback and in the design preview.
 */
import type { CmsType, CmsTypeData } from './cms';

export type LaunchSeed<T extends CmsType = CmsType> = { type: T; title: string; slug?: string; order?: number; data: CmsTypeData[T]; publish?: boolean };

const p = (...paras: string[]) => paras.map((x) => (x.startsWith('<') ? x : `<p>${x}</p>`)).join('');

const DESTINATIONS: [string, string, string, string, [string, string], 'lake' | 'peaks' | 'temple' | 'jungle' | 'plains' | 'hills', boolean][] = [
  ['Pokhara', 'PKR', 'Gandaki', 'Phewa Lake, paragliding and Annapurna sunrises', ['#0B5D5B', '#6DBDB6'], 'lake', true],
  ['Bhairahawa', 'BWA', 'Lumbini', 'Lumbini, birthplace of the Buddha', ['#9A5F05', '#FAD98F'], 'temple', false],
  ['Bharatpur', 'BHR', 'Bagmati', 'Chitwan National Park — rhinos and river safaris', ['#23573A', '#7CC49A'], 'jungle', false],
  ['Biratnagar', 'BIR', 'Koshi', 'Eastern trade hub and Koshi Tappu wetlands', ['#1D5E85', '#B4DDF1'], 'plains', false],
  ['Tumlingtar', 'TMI', 'Koshi', 'Start of the Makalu and Arun valley treks', ['#1D3F85', '#A9C1F1'], 'peaks', false],
  ['Janakpur', 'JKR', 'Madhesh', 'Janaki Mandir and Mithila art', ['#B8202E', '#F7A1A8'], 'temple', false],
  ['Nepalgunj', 'KEP', 'Lumbini', 'Gateway to Bardia and the far west', ['#5B3A8F', '#C9B4F1'], 'jungle', false],
  ['Bhadrapur', 'BDP', 'Koshi', 'Tea gardens of Jhapa and Ilam', ['#2F6B3A', '#A8D5A2'], 'hills', false],
];

const CITY: Record<string, string> = { KTM: 'Kathmandu', PKR: 'Pokhara', BWA: 'Bhairahawa', BIR: 'Biratnagar', BHR: 'Bharatpur', KEP: 'Nepalgunj', BDP: 'Bhadrapur', DHI: 'Dhangadhi' };
const ROUTES: [string, string, number][] = [
  ['KTM', 'PKR', 25],
  ['KTM', 'BWA', 35],
  ['KTM', 'BIR', 40],
  ['KTM', 'BHR', 20],
  ['KTM', 'KEP', 55],
  ['KTM', 'BDP', 50],
  ['KTM', 'DHI', 75],
  ['PKR', 'BWA', 30],
];

const FAQ = [
  { q: 'How much baggage can I take?', a: 'Domestic fares usually include 20 kg checked baggage and one 5 kg hand bag. The exact allowance is shown on each fare before you book and on your e-ticket.' },
  { q: 'What’s the difference between a reservation and a ticket?', a: 'A reservation (PNR) holds your seat for a short time while you pay. Your seat is only guaranteed once the airline issues the e-ticket, which happens after your payment is verified.' },
  { q: 'How do cancellations and refunds work?', a: 'Request a cancellation from Manage booking. Our team handles it with the airline under the fare rules; any refund goes back to your original payment method.' },
  { q: 'What ID do I need at the airport?', a: 'Nepali citizens need a citizenship certificate, passport or national ID. Indian nationals need a passport or voter ID. Other foreign nationals need a passport. Names must match the ticket.' },
  { q: 'When should I reach the airport?', a: 'Report at least one hour before domestic departure. Check flight status on the day — mountain weather can change schedules.' },
  { q: 'Can I book an infant?', a: 'Our current airline partner doesn’t accept infants through online booking. Book the adults here, then contact the airline to add the infant.' },
];

const seo = (title: string, description: string) => ({ title, description, canonicalUrl: '', ogTitle: '', ogDescription: '', ogImageId: null, robotsIndex: true, robotsFollow: true });

export const LAUNCH_CONTENT: LaunchSeed[] = [
  {
    type: 'homepage',
    title: 'Homepage layout',
    data: {
      sections: [
        { key: 'trust', enabled: true },
        { key: 'banners', enabled: true, eyebrow: 'What’s new', title: 'Fly somewhere new this season' },
        { key: 'campaigns', enabled: true, eyebrow: 'Campaigns', title: 'Travel ideas from eYatra' },
        { key: 'routes', enabled: true, eyebrow: 'Popular flight routes', title: 'Where Nepal is flying this week', subtitle: 'Tap a route to see tomorrow’s live seats and fares.' },
        { key: 'destinations', enabled: true, eyebrow: 'Popular domestic destinations', title: 'Discover Nepal, an hour or less away' },
        { key: 'howItWorks', enabled: true, eyebrow: 'Booking made simple', title: 'From search to boarding pass in three steps' },
        { key: 'inspiration', enabled: true, eyebrow: 'Travel inspiration', title: 'Short flights, big stories' },
        { key: 'whyChoose', enabled: true, eyebrow: 'Why book with eYatra', title: 'Built for Nepali travellers, honest by design.' },
        { key: 'support', enabled: true, eyebrow: 'Customer support', title: 'We’re here before, during and after your flight.' },
      ],
      whyChooseBody: 'We connect directly to airline reservation systems, so what you see is what the airline has — no screenshots of old fares, no surprise fees at the counter.',
      seo: seo('eYatra — Flights across Nepal', 'Book domestic flights in Nepal with live airline fares, every tax itemised and e-tickets in minutes.'),
    },
  },
  {
    type: 'hero',
    title: 'Main hero',
    data: {
      eyebrow: 'Domestic flights across Nepal',
      heading: 'Fly across Nepal,',
      highlight: 'fares you can trust.',
      subheading: 'Live seats straight from the airline, every tax itemised before you pay, and your e-ticket in minutes.',
      backgroundImageId: null,
      desktopImageId: null,
      mobileImageId: null,
      ctaLabel: '',
      ctaHref: '',
      showPopularRoutes: true,
    },
  },
  ...DESTINATIONS.map(([name, code, region, description, colors, motif, featured], i): LaunchSeed<'destination'> => ({
    type: 'destination',
    title: name,
    order: i,
    // The last two were not on the homepage before the CMS; they start as drafts.
    publish: i < 6,
    data: { airportCode: code, region, description, imageId: null, featured, colors, motif },
  })),
  ...ROUTES.map(([o, d, m], i): LaunchSeed<'route'> => ({
    type: 'route',
    title: `${CITY[o]} to ${CITY[d]}`,
    order: i,
    data: { origin: o, destination: d, description: '', imageId: null, durationMinutes: m },
  })),
  {
    type: 'article',
    title: 'Sunrise over the Annapurnas',
    slug: 'sunrise-over-the-annapurnas',
    order: 0,
    data: {
      excerpt: 'Fly 25 minutes from Kathmandu, then catch first light from Sarangkot.',
      imageId: null,
      category: 'Destination Guides',
      author: 'eYatra team',
      publishDate: null,
      destinationCode: 'PKR',
      body: p(
        'Pokhara is one of the shortest hops in the domestic network, which makes it an easy weekend escape from Kathmandu.',
        '<h2>Plan the morning</h2>',
        'Sarangkot, above the lakeside, is the classic viewpoint for sunrise over the Annapurna range. Leave before dawn and dress warmly — mornings are cold for most of the year.',
        '<h2>Before you fly</h2>',
        '<ul><li>Mountain weather can change schedules, so check flight status on the day.</li><li>Report at least one hour before departure.</li></ul>',
      ),
      seo: seo('Sunrise over the Annapurnas — Pokhara weekend guide', 'A short flight from Kathmandu to Pokhara and a dawn walk to Sarangkot.'),
    },
  },
  {
    type: 'article',
    title: 'Walk where the Buddha was born',
    slug: 'walk-where-the-buddha-was-born',
    order: 1,
    data: {
      excerpt: 'The sacred garden at Lumbini is a short drive from Gautam Buddha Airport.',
      imageId: null,
      category: 'Nepal Tourism',
      author: 'eYatra team',
      publishDate: null,
      destinationCode: 'BWA',
      body: p('Gautam Buddha International Airport at Bhairahawa is the closest airport to Lumbini, the birthplace of the Buddha and a UNESCO World Heritage Site.', 'The sacred garden, the Maya Devi Temple and the monastic zone are best explored early in the day.'),
      seo: seo('Lumbini by air — visiting the Buddha’s birthplace', 'Fly to Bhairahawa and visit Lumbini’s sacred garden.'),
    },
  },
  {
    type: 'article',
    title: 'Rhinos before breakfast',
    slug: 'rhinos-before-breakfast',
    order: 2,
    data: {
      excerpt: 'Bharatpur puts Chitwan National Park less than half an hour away.',
      imageId: null,
      category: 'Destination Guides',
      author: 'eYatra team',
      publishDate: null,
      destinationCode: 'BHR',
      body: p('Bharatpur Airport is the gateway to Chitwan National Park, home to one-horned rhinos, gharials and hundreds of bird species.', 'Book park activities through licensed operators and follow your guide’s instructions at all times.'),
      seo: seo('Chitwan from Bharatpur — a wildlife weekend', 'Fly to Bharatpur for Chitwan National Park.'),
    },
  },
  {
    type: 'article',
    title: 'Tea country in the east',
    slug: 'tea-country-in-the-east',
    order: 3,
    data: {
      excerpt: 'Rolling estates of Ilam and Jhapa, a scenic hop from Bhadrapur.',
      imageId: null,
      category: 'Travel Guides',
      author: 'eYatra team',
      publishDate: null,
      destinationCode: 'BDP',
      body: p('Bhadrapur’s Chandragadhi Airport is the nearest airport to the tea gardens of Jhapa and the hills of Ilam.', 'Allow a few days: the estates reward slow travel.'),
      seo: seo('Ilam and Jhapa tea country — getting there by air', 'Fly to Bhadrapur for the tea gardens of eastern Nepal.'),
    },
  },
  ...(
    [
      ['Direct airline connection', 'Seats and PNRs come from the airline itself, confirmed before you pay.', 'BadgeCheck'],
      ['Transparent fares', 'Base fare, fuel surcharge, VAT, PSC and our service fee — line by line.', 'Receipt'],
      ['Payments verified server-side', 'Tickets are issued only after we confirm payment with your wallet provider.', 'ShieldCheck'],
      ['Your trip in your pocket', 'Download or print e-tickets and check booking status any time.', 'Smartphone'],
    ] as const
  ).map(([title, description, icon], i): LaunchSeed<'feature'> => ({ type: 'feature', title, order: i, data: { description, icon } })),
  {
    type: 'page',
    title: 'About eYatra',
    slug: 'about-us',
    data: {
      body: p(
        'eYatra is a Nepali flight booking platform that connects travellers directly to airline reservation systems.',
        'Fares and seats come live from the airline when you search. Every tax and fee is itemised before you pay, and your e-ticket is issued by the airline only after your payment has been verified.',
        '<h2>Our airline partners</h2>',
        'Buddha Air is our first airline partner, with more domestic carriers planned.',
      ),
      imageId: null,
      faqItems: [],
      seo: seo('About eYatra', 'eYatra connects travellers in Nepal directly to airline reservation systems.'),
    },
  },
  {
    type: 'page',
    title: 'Contact us',
    slug: 'contact-us',
    data: {
      body: p('Our support team helps with bookings, payments, tickets and cancellations.', '<h2>Before you call</h2>', 'Keep your eYatra booking reference (it starts with EY) or the airline PNR ready, along with the email address used for the booking.'),
      imageId: null,
      faqItems: [],
      seo: seo('Contact eYatra support', 'Phone and email support for eYatra flight bookings.'),
    },
  },
  {
    type: 'page',
    title: 'Frequently asked questions',
    slug: 'faqs',
    data: { body: p('Answers to the questions travellers ask us most.'), imageId: null, faqItems: FAQ, seo: seo('Frequently asked questions', 'Baggage, tickets, ID, check-in, cancellations and refunds.') },
  },
  {
    type: 'page',
    title: 'Terms and conditions',
    slug: 'terms-and-conditions',
    data: {
      body: p(
        'Bookings made on eYatra are subject to the airline’s conditions of carriage and the fare rules shown at checkout.',
        '<h2>Reservations and tickets</h2>',
        'A reservation holds a seat for a limited time while you pay. A booking is confirmed only when the airline issues an e-ticket.',
        '<h2>Passenger details</h2>',
        'Names and identity details must match the identification presented at the airport.',
      ),
      imageId: null,
      faqItems: [],
      seo: seo('Terms and conditions', 'Terms that apply to bookings made on eYatra.'),
    },
  },
  {
    type: 'page',
    title: 'Privacy policy',
    slug: 'privacy-policy',
    data: {
      body: p('We use your details only to book and manage your travel, and share them only with the airline and the payment provider you choose.', '<h2>What we collect</h2>', 'Passenger names, contact details and booking history, plus payment references from your payment provider. We do not store card or wallet credentials.'),
      imageId: null,
      faqItems: [],
      seo: seo('Privacy policy', 'How eYatra uses and protects your personal information.'),
    },
  },
  {
    type: 'page',
    title: 'Cancellation policy',
    slug: 'cancellation-policy',
    data: {
      body: p('Request a cancellation from Manage booking. Our operations team processes it with the airline under the fare rules of your ticket.', 'Unpaid reservations are released automatically when the hold expires.'),
      imageId: null,
      faqItems: [],
      seo: seo('Cancellation policy', 'How to cancel a flight booked on eYatra.'),
    },
  },
  {
    type: 'page',
    title: 'Refund policy',
    slug: 'refund-policy',
    data: {
      body: p('Refunds follow the airline’s fare rules. Approved refunds go back to the original payment method.', 'You can follow the status of a cancellation and refund from Manage booking.'),
      imageId: null,
      faqItems: [],
      seo: seo('Refund policy', 'How refunds work for flights booked on eYatra.'),
    },
  },
  {
    type: 'navigation',
    title: 'Main navigation',
    data: {
      items: [
        { id: 'flights', label: 'Flights', kind: 'internal', href: '/', enabled: true, children: [] },
        { id: 'manage', label: 'Manage booking', kind: 'internal', href: '/manage', enabled: true, children: [] },
        { id: 'status', label: 'Flight status', kind: 'internal', href: '/status', enabled: true, children: [] },
        { id: 'inspiration', label: 'Inspiration', kind: 'internal', href: '/inspiration', enabled: true, children: [] },
        {
          id: 'support',
          label: 'Support',
          kind: 'internal',
          href: '/help',
          enabled: true,
          children: [
            { id: 'help', label: 'Help centre', kind: 'internal', href: '/help', enabled: true, children: [] },
            { id: 'faqs', label: 'FAQs', kind: 'page', href: '/faqs', enabled: true, children: [] },
            { id: 'contact', label: 'Contact us', kind: 'page', href: '/contact-us', enabled: true, children: [] },
          ],
        },
      ],
    },
  },
  {
    type: 'footer',
    title: 'Site footer',
    data: {
      description: 'Domestic flights across Nepal with live airline fares, every tax shown up front, and e-tickets in minutes.',
      companyName: 'eYatra Pvt. Ltd.',
      address: 'Kathmandu, Nepal',
      registration: '',
      // Same placeholders the site used before (apps/web/src/lib/brand.ts) — replace before launch.
      contact: { phoneDisplay: '01-5970000', phoneHref: 'tel:+97715970000', mobileDisplay: '9801000000', email: 'support@eyatra.com.np', hours: '24/7' },
      columns: [
        { title: 'Book', links: [{ label: 'Search flights', href: '/' }, { label: 'Manage booking', href: '/manage' }, { label: 'Flight status', href: '/status' }, { label: 'My trips', href: '/account' }] },
        { title: 'Support', links: [{ label: 'Help centre', href: '/help' }, { label: 'FAQs', href: '/faqs' }, { label: 'Cancellation policy', href: '/cancellation-policy' }, { label: 'Contact us', href: '/contact-us' }] },
        { title: 'Company', links: [{ label: 'About eYatra', href: '/about-us' }, { label: 'Travel inspiration', href: '/inspiration' }] },
      ],
      legalLinks: [{ label: 'Terms', href: '/terms-and-conditions' }, { label: 'Privacy', href: '/privacy-policy' }, { label: 'Refunds', href: '/refund-policy' }],
      social: [],
      copyright: '© {year} eYatra Pvt. Ltd. · Kathmandu, Nepal · Fares in Nepali Rupees (NPR)',
      paymentMethods: [{ name: 'eSewa', imageId: null }, { name: 'Khalti', imageId: null }, { name: 'connectIPS', imageId: null }],
    },
  },
];

