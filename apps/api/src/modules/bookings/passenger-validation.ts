import { z } from 'zod';

const NAME = /^[A-Za-z][A-Za-z .'-]*$/;

export const TITLES = { ADULT: ['Mr', 'Mrs', 'Ms', 'Miss'], CHILD: ['Mstr', 'Miss'] } as const;

export const passengerSchema = z.object({
  paxType: z.enum(['ADULT', 'CHILD']),
  title: z.string().trim(),
  firstName: z.string().trim().min(1, 'First name is required').max(40).regex(NAME, 'Use English letters only'),
  lastName: z.string().trim().min(1, 'Last name is required').max(40).regex(NAME, 'Use English letters only'),
  gender: z.enum(['MALE', 'FEMALE']),
  nationality: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'Use a 2-letter country code'),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullish(),
  royalClubCardNumber: z
    .string()
    .trim()
    .max(30)
    .regex(/^[A-Za-z0-9-]*$/)
    .nullish(),
});

export const contactSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(254),
  phone: z
    .string()
    .trim()
    .transform((s) => s.replace(/[\s-]/g, ''))
    .pipe(z.string().regex(/^(\+?977)?9\d{9}$|^\+?\d{8,15}$/, 'Enter a valid mobile number')),
});

export type PassengerIn = z.infer<typeof passengerSchema>;

/** Age in whole years on a given date. */
export function ageOn(dob: string, on: string): number {
  const [y, m, d] = dob.split('-').map(Number);
  const [Y, M, D] = on.split('-').map(Number);
  let age = Y - y;
  if (M < m || (M === m && D < d)) age--;
  return age;
}

/** Domestic Nepal rules: child 2–11 years on travel date; adult 12+. Infants (<2) are not bookable via the API. */
export function validatePassengers(
  passengers: PassengerIn[],
  expected: { adults: number; children: number; nationality: string; travelDate: string; lastTravelDate: string },
): string[] {
  const errors: string[] = [];
  const adults = passengers.filter((p) => p.paxType === 'ADULT').length;
  const children = passengers.filter((p) => p.paxType === 'CHILD').length;
  if (adults !== expected.adults || children !== expected.children) {
    errors.push(`Expected ${expected.adults} adult(s) and ${expected.children} child(ren), got ${adults} and ${children}.`);
  }
  const today = new Date().toISOString().slice(0, 10);
  const seen = new Set<string>();
  passengers.forEach((p, i) => {
    const label = `Passenger ${i + 1}`;
    if (!(TITLES[p.paxType] as readonly string[]).includes(p.title)) errors.push(`${label}: title must be one of ${TITLES[p.paxType].join(', ')}.`);
    if (p.paxType === 'CHILD' && !p.dateOfBirth) errors.push(`${label}: date of birth is required for children.`);
    if (p.dateOfBirth) {
      if (p.dateOfBirth > today) errors.push(`${label}: date of birth cannot be in the future.`);
      const age = ageOn(p.dateOfBirth, expected.travelDate);
      const ageLast = ageOn(p.dateOfBirth, expected.lastTravelDate);
      if (p.paxType === 'CHILD' && (age < 2 || ageLast >= 12)) errors.push(`${label}: a child must be 2–11 years old on the travel dates.`);
      if (p.paxType === 'ADULT' && age < 12) errors.push(`${label}: adults must be 12 or older on the travel date.`);
      if (age > 120) errors.push(`${label}: check the date of birth.`);
    }
    // Nationality drives the fare (Nepali/Indian vs foreign) — must match the searched fare.
    if (p.nationality !== expected.nationality) {
      errors.push(`${label}: nationality ${p.nationality} differs from the fare searched (${expected.nationality}). Please search again with the correct nationality.`);
    }
    const key = `${p.firstName.toLowerCase()}|${p.lastName.toLowerCase()}|${p.dateOfBirth ?? ''}`;
    if (seen.has(key)) errors.push(`${label}: duplicate passenger.`);
    seen.add(key);
  });
  return errors;
}
