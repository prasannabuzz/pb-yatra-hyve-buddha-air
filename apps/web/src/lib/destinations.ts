/**
 * Static editorial content about Nepali destinations (descriptions, colours,
 * airport names). This is marketing copy, not flight data: fares and seats
 * always come from the airline API (or the demo mock in preview mode).
 */
export interface DestinationInfo {
  code: string;
  city: string;
  airport: string;
  region: string;
  tagline: string;
  /** Two-stop gradient used for destination artwork. */
  colors: [string, string];
  /** Icon-ish motif for generated artwork. */
  motif: 'lake' | 'peaks' | 'temple' | 'jungle' | 'plains' | 'hills';
}

export const DESTINATIONS: Record<string, DestinationInfo> = {
  KTM: { code: 'KTM', city: 'Kathmandu', airport: 'Tribhuvan International Airport', region: 'Bagmati', tagline: 'Temples, durbar squares and the gateway to the Himalaya', colors: ['#8F1823', '#F4B43C'], motif: 'temple' },
  PKR: { code: 'PKR', city: 'Pokhara', airport: 'Pokhara International Airport', region: 'Gandaki', tagline: 'Phewa Lake, paragliding and Annapurna sunrises', colors: ['#0B5D5B', '#6DBDB6'], motif: 'lake' },
  BWA: { code: 'BWA', city: 'Bhairahawa', airport: 'Gautam Buddha International Airport', region: 'Lumbini', tagline: 'Lumbini, birthplace of the Buddha', colors: ['#9A5F05', '#FAD98F'], motif: 'temple' },
  BIR: { code: 'BIR', city: 'Biratnagar', airport: 'Biratnagar Airport', region: 'Koshi', tagline: 'Eastern trade hub and Koshi Tappu wetlands', colors: ['#1D5E85', '#B4DDF1'], motif: 'plains' },
  BDP: { code: 'BDP', city: 'Bhadrapur', airport: 'Chandragadhi Airport', region: 'Koshi', tagline: 'Tea gardens of Jhapa and Ilam', colors: ['#2F6B3A', '#A8D5A2'], motif: 'hills' },
  KEP: { code: 'KEP', city: 'Nepalgunj', airport: 'Nepalgunj Airport', region: 'Lumbini', tagline: 'Gateway to Bardia and the far west', colors: ['#5B3A8F', '#C9B4F1'], motif: 'jungle' },
  DHI: { code: 'DHI', city: 'Dhangadhi', airport: 'Dhangadhi Airport', region: 'Sudurpashchim', tagline: 'Shuklaphanta and far-western Terai', colors: ['#7A4B12', '#F7C65E'], motif: 'plains' },
  BHR: { code: 'BHR', city: 'Bharatpur', airport: 'Bharatpur Airport', region: 'Bagmati', tagline: 'Chitwan National Park — rhinos and river safaris', colors: ['#23573A', '#7CC49A'], motif: 'jungle' },
  JKR: { code: 'JKR', city: 'Janakpur', airport: 'Janakpur Airport', region: 'Madhesh', tagline: 'Janaki Mandir and Mithila art', colors: ['#B8202E', '#F7A1A8'], motif: 'temple' },
  SIF: { code: 'SIF', city: 'Simara', airport: 'Simara Airport', region: 'Madhesh', tagline: 'Industrial corridor near Birgunj', colors: ['#46525F', '#CBD3DC'], motif: 'plains' },
  TMI: { code: 'TMI', city: 'Tumlingtar', airport: 'Tumlingtar Airport', region: 'Koshi', tagline: 'Start of the Makalu and Arun valley treks', colors: ['#1D3F85', '#A9C1F1'], motif: 'peaks' },
  SKH: { code: 'SKH', city: 'Surkhet', airport: 'Surkhet Airport', region: 'Karnali', tagline: 'Karnali province capital and Rara gateway', colors: ['#0E716D', '#CFEBE8'], motif: 'hills' },
  RJB: { code: 'RJB', city: 'Rajbiraj', airport: 'Rajbiraj Airport', region: 'Madhesh', tagline: 'Saptari and the Koshi barrage', colors: ['#9A5F05', '#FDEBC5'], motif: 'plains' },
};

export const destinationOf = (code: string): DestinationInfo | undefined => DESTINATIONS[code];

export const POPULAR_DESTINATIONS = ['PKR', 'BWA', 'BHR', 'BIR', 'TMI', 'JKR'];

export const POPULAR_ROUTES: [string, string][] = [
  ['KTM', 'PKR'],
  ['KTM', 'BWA'],
  ['KTM', 'BIR'],
  ['KTM', 'BHR'],
  ['KTM', 'KEP'],
  ['KTM', 'BDP'],
  ['KTM', 'DHI'],
  ['PKR', 'BWA'],
];

export const INSPIRATION = [
  { title: 'Sunrise over the Annapurnas', place: 'PKR', blurb: 'Fly 25 minutes from Kathmandu, then catch first light from Sarangkot.', minutes: 25, tag: 'Weekend escape' },
  { title: 'Walk where the Buddha was born', place: 'BWA', blurb: 'The sacred garden at Lumbini is a short drive from Gautam Buddha Airport.', minutes: 35, tag: 'Pilgrimage' },
  { title: 'Rhinos before breakfast', place: 'BHR', blurb: 'Bharatpur puts Chitwan National Park less than half an hour away.', minutes: 20, tag: 'Wildlife' },
  { title: 'Tea country in the east', place: 'BDP', blurb: 'Rolling estates of Ilam and Jhapa, a scenic hop from Bhadrapur.', minutes: 50, tag: 'Slow travel' },
];
