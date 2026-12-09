/** Trimmed REAL responses captured from the Buddha Air UAT sandbox on 2026-12-09 (no credentials, test passenger data). */
export const SANDBOX_SECTORS = {
  payload: [
    { name: 'BHADRAPUR', code: 'BDP' },
    { name: 'KATHMANDU', code: 'KTM' },
    { name: 'POKHARA', code: 'PKR' },
    { name: 'VARANASI', code: 'VNS' },
  ],
  code: 200,
  success: true,
  message: 'Success.',
};

const flight = (id: string, no: string, dep: string, arr: string, pair: string, fare: object) => ({
  flight_search_id: id,
  flight_date: '2026-12-23',
  flight_no: no,
  class_code: 'Y',
  departure_city: pair.startsWith('KTM') ? 'KATHMANDU' : 'POKHARA',
  flight_time: dep,
  arrival_city: pair.startsWith('KTM') ? 'POKHARA' : 'KATHMANDU',
  arrival_time: arr,
  sector_pair: pair,
  air_fare: [fare],
  baggage: 25,
  refund: true,
  cancellation_before_24: '10%',
  cancellation_after_24: '33%',
});

export const NPR_FARE = { fare_charge: 3645.0, surcharge: 1795.0, child_fare_charge: 2442.15, child_surcharge: 1795.0, discount: 0.0, child_discount: 0.0, psc: 500.0, vat: 673.65, child_vat: 528.35, gst: 0.0, child_gst: 0.0, commission_amt: 258.07, child_commission_amt: 172.9, net_fare: 6355.58, child_net_fare: 5092.6, currency: 'NPR' };
export const USD_FARE = { fare_charge: 70.0, surcharge: 18.0, child_fare_charge: 46.9, child_surcharge: 18.0, discount: 0.0, child_discount: 0.0, psc: 5.0, vat: 10.08, child_vat: 7.52, gst: 0.0, child_gst: 0.0, commission_amt: 10.5, child_commission_amt: 7.04, net_fare: 92.58, child_net_fare: 70.38, currency: 'USD' };

export const searchResponse = (fare: object, round = false) => ({
  payload: {
    outbound_flights: [flight('01a25921-f143-75b7-a732-bd25325d2504', '601', '06:50:00', '07:15:00', 'KTM-PKR', fare)],
    inbound_flights: round ? [flight('01a25922-8531-7582-a6fe-deed751ac935', '670', '06:30:00', '06:55:00', 'PKR-KTM', fare)] : [],
  },
  code: 200,
  success: true,
  message: 'Success.',
});

export const RESERVE_RESPONSE = {
  payload: { pnr: 'MXS5TN', no_of_pax: 1, ttl: '2026-12-09T10:49:32.554038', flights: [{ flight_date: '2026-12-23', flight_no: 'U4 601', flight_time: '06:50', sector_pair: 'KTM-PKR', class_code: 'Y', flight_search_id: '01a25922-8471-7649-aa0a-c6042d0f67f4' }], booking_status: 'OK' },
  message: 'Success.',
  success: true,
  code: 200,
};

export const ISSUE_RESPONSE = {
  payload: [
    { pnr: 'MXS5TN', title: 'Mr', name: 'Ram Bahadur Thapa Magar', gender: 'MALE', pax_type: 'ADULT', nationality: 'NP', issue_date: '2026-12-09', flight_no: '601', flight_date: '2026-12-23', ticket_no: '30170608', sector_pair: 'KTM-PKR', currency: 'NPR', fare_charge: 3645.0, surcharge: 1795.0, psc: 500.0, vat: 673.65, gst: 0, commission_amt: 258.07, refundable: true, baggage: 25 },
  ],
  message: 'Success.',
  success: true,
  code: 200,
};

export const LOOKUP_EMPTY = { payload: [], code: 200, success: true, message: 'success' };
export const ERROR_NO_FLIGHTS = { payload: null, code: 400, success: false, message: 'No flights found' };
export const ERROR_CREDENTIALS = { payload: null, code: 400, success: false, message: 'Invalid username or password' };
export const STATUS_RESPONSE = {
  payload: [
    { flight_no: '601', departure: 'KATHMANDU', arrival: 'POKHARA', flight_time: '06:50', revised_time: '07:05', flight_status: 'DELAYED', flight_remarks: 'Weather' },
    { flight_no: '607', departure: 'KATHMANDU', arrival: 'POKHARA', flight_time: '07:00', revised_time: '07:00', flight_status: null, flight_remarks: '' },
  ],
  message: 'Success.',
  success: true,
  code: 200,
};
