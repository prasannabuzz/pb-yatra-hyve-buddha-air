import { useMemo, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Baby, Lock, Mail, Pencil, Phone, Plane, ShieldCheck, User, UserRound } from 'lucide-react';
import type { PassengerInput, PricedOffer } from '@eyatra/shared';
import { cx } from '@eyatra/ui';
import { AirlineLogo } from '../components/AirlineLogo';
import { FareTable } from '../components/FlightCard';
import { Alert, Button, Card, Checkbox, Field, Input, Select, Stepper } from '../components/ui';
import { useApp } from '../lib/app-context';
import { api, ApiError } from '../lib/api';
import { fmtDate, fmtDuration, money, nepalToday } from '../lib/format';
import { clearCheckout, loadCheckout } from '../lib/store';

const TITLES = { ADULT: ['Mr', 'Mrs', 'Ms', 'Miss'], CHILD: ['Mstr', 'Miss'] } as const;
const NAME = /^[A-Za-z][A-Za-z .'-]*$/;
const NAT_LABEL: Record<string, string> = { NP: 'Nepali', IN: 'Indian', US: 'Foreign national' };

interface PaxForm extends PassengerInput {
  key: string;
}

function emptyPax(paxType: 'ADULT' | 'CHILD', nationality: string, i: number): PaxForm {
  return { key: `${paxType}-${i}`, paxType, title: paxType === 'ADULT' ? 'Mr' : 'Mstr', firstName: '', lastName: '', gender: 'MALE', nationality, dateOfBirth: '', royalClubCardNumber: '' };
}

function age(dob: string, on: string) {
  const [y, m, d] = dob.split('-').map(Number);
  const [Y, M, D] = on.split('-').map(Number);
  return Y - y - (M < m || (M === m && D < d) ? 1 : 0);
}

export function SegmentSummary({ o, label }: { o: PricedOffer; label: string }) {
  return (
    <div className="rounded-2xl bg-cloud p-4 ring-1 ring-line">
      <div className="mb-3 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-ink-faint">
        <span>{label}</span>
        <span>{fmtDate(o.departureDate)}</span>
      </div>
      <div className="flex items-center gap-3">
        <AirlineLogo code={o.airlineCode} size="sm" />
        <div className="flex flex-1 items-center gap-2">
          <div>
            <p className="text-lg font-extrabold tabular text-ink">{o.departureTime ?? '—'}</p>
            <p className="text-xs font-bold text-ink-soft">{o.origin}</p>
          </div>
          <div className="flex flex-1 flex-col items-center px-1 text-[11px] text-ink-faint">
            {fmtDuration(o.durationMinutes)}
            <span className="my-1 h-px w-full bg-line-strong" />
            {o.flightNumber}
          </div>
          <div className="text-right">
            <p className="text-lg font-extrabold tabular text-ink">{o.arrivalTime ?? '—'}</p>
            <p className="text-xs font-bold text-ink-soft">{o.destination}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function CheckoutPage() {
  const state = useMemo(loadCheckout, []);
  const { user } = useApp();
  const navigate = useNavigate();
  const [step, setStep] = useState<'details' | 'review'>('details');
  const [pax, setPax] = useState<PaxForm[]>(() =>
    state
      ? [...Array.from({ length: state.search.adults }, (_, i) => emptyPax('ADULT', state.search.nationality, i)), ...Array.from({ length: state.search.children }, (_, i) => emptyPax('CHILD', state.search.nationality, i))]
      : [],
  );
  const [contact, setContact] = useState({ name: user?.fullName ?? '', email: user?.email ?? '', phone: user?.phone ?? '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<ApiError | null>(null);
  const [agree, setAgree] = useState(false);

  if (!state) return <Navigate to="/" replace />;
  const { search, outbound, inbound } = state;
  const lastDate = inbound?.departureDate ?? outbound.departureDate;

  const combined = (() => {
    const map = new Map<string, (typeof outbound.breakdown)[number]>();
    for (const o of [outbound, inbound].filter(Boolean) as PricedOffer[]) {
      for (const b of o.breakdown) {
        const m = map.get(b.paxType);
        if (!m) map.set(b.paxType, { ...b });
        else for (const k of ['fareCharge', 'surcharge', 'commission', 'vat', 'gst', 'psc', 'netFare', 'serviceFee', 'totalPerPax'] as const) m[k] = Math.round((m[k] + b[k]) * 100) / 100;
      }
    }
    return [...map.values()];
  })();
  const total = outbound.totalAmount + (inbound?.totalAmount ?? 0);

  const update = (i: number, patch: Partial<PaxForm>) => setPax((p) => p.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const validateDetails = () => {
    const e: Record<string, string> = {};
    const today = nepalToday();
    pax.forEach((p, i) => {
      if (!p.firstName.trim()) e[`p${i}.firstName`] = 'Enter first name as on ID';
      else if (!NAME.test(p.firstName.trim())) e[`p${i}.firstName`] = 'Use English letters only';
      if (!p.lastName.trim()) e[`p${i}.lastName`] = 'Enter last name as on ID';
      else if (!NAME.test(p.lastName.trim())) e[`p${i}.lastName`] = 'Use English letters only';
      if (p.paxType === 'CHILD') {
        if (!p.dateOfBirth) e[`p${i}.dateOfBirth`] = 'Required for children';
        else if (p.dateOfBirth > today || age(p.dateOfBirth, outbound.departureDate) < 2 || age(p.dateOfBirth, lastDate) >= 12) e[`p${i}.dateOfBirth`] = 'Child must be 2–11 years old on travel dates';
      } else if (p.dateOfBirth && age(p.dateOfBirth, outbound.departureDate) < 12) e[`p${i}.dateOfBirth`] = 'Adults must be 12 or older';
    });
    if (contact.name.trim().length < 2) e['c.name'] = 'Enter contact name';
    if (!/^\S+@\S+\.\S+$/.test(contact.email.trim())) e['c.email'] = 'Enter a valid email — your e-ticket is sent here';
    if (!/^(\+?977)?9\d{9}$|^\+?\d{8,15}$/.test(contact.phone.replace(/[\s-]/g, ''))) e['c.phone'] = 'Enter a valid mobile number, e.g. 98XXXXXXXX';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const toReview = (ev: FormEvent) => {
    ev.preventDefault();
    if (!validateDetails()) {
      setTimeout(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    setStep('review');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const submit = async () => {
    setApiError(null);
    if (!agree) return setErrors({ agree: 'Please confirm the passenger names and fare rules' });
    setSubmitting(true);
    try {
      const res = await api.createBooking(
        {
          outboundOfferId: outbound.offerId,
          inboundOfferId: inbound?.offerId ?? null,
          passengers: pax.map(({ key: _k, ...p }) => ({ ...p, firstName: p.firstName.trim(), lastName: p.lastName.trim(), dateOfBirth: p.dateOfBirth || null, royalClubCardNumber: p.royalClubCardNumber || null })),
          contact: { name: contact.name.trim(), email: contact.email.trim(), phone: contact.phone.replace(/[\s-]/g, '') },
        },
        state.idempotencyKey,
      );
      clearCheckout();
      navigate(`/booking/${res.booking.reference}`, { replace: true, state: { reservationError: res.reservationError } });
    } catch (e) {
      setApiError(e instanceof ApiError ? e : new ApiError(0, 'ERROR', 'Could not create booking'));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSubmitting(false);
    }
  };

  const summary = (
    <aside className="lg:sticky lg:top-24 lg:self-start">
      <Card className="overflow-hidden">
        <div className="border-b border-line bg-brand-900 px-5 py-4 text-white">
          <p className="text-xs font-bold uppercase tracking-wider text-brand-200">Your trip</p>
          <p className="mt-0.5 text-lg font-extrabold">
            {outbound.origin} {inbound ? '⇄' : '→'} {outbound.destination}
          </p>
          <p className="text-sm text-brand-200">
            {pax.length} traveller{pax.length > 1 ? 's' : ''} · {NAT_LABEL[search.nationality] ?? search.nationality} fare
          </p>
        </div>
        <div className="space-y-3 p-5">
          <SegmentSummary o={outbound} label="Departure" />
          {inbound && <SegmentSummary o={inbound} label="Return" />}
          <div className="pt-2">
            <FareTable breakdown={combined} total={total} currency={outbound.currency} />
          </div>
          <p className="flex gap-2 rounded-xl bg-sky-50 p-3 text-xs text-sky-700">
            <ShieldCheck className="h-4 w-4 shrink-0" /> We re-confirm the fare with {outbound.airlineName} before holding your seat. If it changes, you’ll be asked first.
          </p>
        </div>
      </Card>
    </aside>
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <button type="button" onClick={() => (step === 'review' ? setStep('details') : navigate(-1))} className="mb-1 inline-flex items-center gap-1 text-sm font-semibold text-brand-700">
            <ArrowLeft className="h-4 w-4" /> {step === 'review' ? 'Edit passenger details' : 'Back to flights'}
          </button>
          <h1 className="text-2xl font-extrabold text-ink sm:text-3xl">{step === 'details' ? 'Who’s flying?' : 'Review your booking'}</h1>
        </div>
        <Stepper current={step === 'details' ? 1 : 2} className="w-full sm:w-auto" />
      </div>

      {apiError && (
        <Alert
          tone="error"
          className="mb-4"
          title={apiError.code === 'OFFER_EXPIRED' ? 'Your selected fare has expired' : 'We could not continue'}
          action={
            apiError.code === 'OFFER_EXPIRED' || apiError.code === 'CONFLICT' ? (
              <Link to={apiError.code === 'CONFLICT' ? '/manage' : '/'} className="font-semibold underline">
                {apiError.code === 'CONFLICT' ? 'View my booking' : 'Search again'}
              </Link>
            ) : undefined
          }
        >
          {apiError.message}
        </Alert>
      )}

      {step === 'details' ? (
        <form onSubmit={toReview} noValidate className="grid gap-6 lg:grid-cols-[1fr_380px]">
          <div className="space-y-5">
            {!user && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-800 ring-1 ring-brand-100">
                <span className="flex items-center gap-2">
                  <UserRound className="h-4 w-4" /> Log in to fill your details faster and keep all trips in one place.
                </span>
                <Link to="/login" className="font-bold underline">
                  Log in
                </Link>
              </div>
            )}
            {pax.map((p, i) => {
              const k = (f: string) => `p${i}.${f}`;
              return (
                <Card key={p.key} as="section" className="p-5 sm:p-6">
                  <h2 className="mb-5 flex items-center gap-3 font-bold text-ink">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-700">{p.paxType === 'ADULT' ? <User className="h-4 w-4" /> : <Baby className="h-4 w-4" />}</span>
                    <span>
                      Traveller {i + 1}
                      <span className="block text-xs font-medium text-ink-faint">{p.paxType === 'ADULT' ? 'Adult (12+ years)' : 'Child (2–11 years)'}</span>
                    </span>
                  </h2>
                  <div className="grid gap-4 sm:grid-cols-[120px_1fr_1fr]">
                    <Field label="Title" htmlFor={k('title')}>
                      <Select id={k('title')} value={p.title} onChange={(e) => update(i, { title: e.target.value, gender: ['Mrs', 'Ms', 'Miss'].includes(e.target.value) ? 'FEMALE' : 'MALE' })}>
                        {TITLES[p.paxType].map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="First & middle name" htmlFor={k('firstName')} error={errors[k('firstName')]}>
                      <Input id={k('firstName')} autoComplete={i === 0 ? 'given-name' : 'off'} placeholder="As on citizenship / passport" value={p.firstName} invalid={!!errors[k('firstName')]} onChange={(e) => update(i, { firstName: e.target.value })} />
                    </Field>
                    <Field label="Last name" htmlFor={k('lastName')} error={errors[k('lastName')]}>
                      <Input id={k('lastName')} autoComplete={i === 0 ? 'family-name' : 'off'} value={p.lastName} invalid={!!errors[k('lastName')]} onChange={(e) => update(i, { lastName: e.target.value })} />
                    </Field>
                    <Field label="Gender" htmlFor={k('gender')}>
                      <Select id={k('gender')} value={p.gender} onChange={(e) => update(i, { gender: e.target.value as 'MALE' | 'FEMALE' })}>
                        <option value="MALE">Male</option>
                        <option value="FEMALE">Female</option>
                      </Select>
                    </Field>
                    <Field label={p.paxType === 'CHILD' ? 'Date of birth' : 'Date of birth (optional)'} htmlFor={k('dateOfBirth')} error={errors[k('dateOfBirth')]}>
                      <Input id={k('dateOfBirth')} type="date" max={nepalToday()} value={p.dateOfBirth ?? ''} invalid={!!errors[k('dateOfBirth')]} onChange={(e) => update(i, { dateOfBirth: e.target.value })} />
                    </Field>
                    <Field label="Nationality" htmlFor={k('nat')} hint="Matches the fare you searched">
                      <Input id={k('nat')} value={NAT_LABEL[p.nationality] ?? p.nationality} readOnly />
                    </Field>
                    <Field label="Royal Club card (optional)" htmlFor={k('rc')} className="sm:col-span-3 sm:max-w-sm" hint="Buddha Air frequent flyer number">
                      <Input id={k('rc')} value={p.royalClubCardNumber ?? ''} onChange={(e) => update(i, { royalClubCardNumber: e.target.value })} inputMode="numeric" />
                    </Field>
                  </div>
                </Card>
              );
            })}

            <Card as="section" className="p-5 sm:p-6">
              <h2 className="font-bold text-ink">Contact details</h2>
              <p className="mb-5 text-sm text-ink-soft">We’ll send the e-ticket and any schedule changes here.</p>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Full name" htmlFor="c-name" error={errors['c.name']}>
                  <Input id="c-name" autoComplete="name" value={contact.name} invalid={!!errors['c.name']} onChange={(e) => setContact({ ...contact, name: e.target.value })} />
                </Field>
                <Field label="Email" htmlFor="c-email" error={errors['c.email']}>
                  <Input id="c-email" type="email" autoComplete="email" value={contact.email} invalid={!!errors['c.email']} onChange={(e) => setContact({ ...contact, email: e.target.value })} />
                </Field>
                <Field label="Mobile number" htmlFor="c-phone" error={errors['c.phone']}>
                  <Input id="c-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="98XXXXXXXX" value={contact.phone} invalid={!!errors['c.phone']} onChange={(e) => setContact({ ...contact, phone: e.target.value })} />
                </Field>
              </div>
            </Card>

            <div className="flex justify-end">
              <Button type="submit" variant="accent" size="lg" className="w-full sm:w-auto">
                Review booking <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
          {summary}
        </form>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
          <div className="space-y-5">
            <Card as="section" className="p-5 sm:p-6">
              <h2 className="mb-4 flex items-center gap-2 font-bold text-ink">
                <Plane className="h-5 w-5 text-brand-600" /> Flights
              </h2>
              <div className="grid gap-3 md:grid-cols-2">
                <SegmentSummary o={outbound} label="Departure" />
                {inbound && <SegmentSummary o={inbound} label="Return" />}
              </div>
              <ul className="mt-4 grid gap-1.5 text-sm text-ink-soft sm:grid-cols-2">
                {[...new Set([...outbound.conditions, ...(inbound?.conditions ?? [])])].map((c) => (
                  <li key={c}>• {c}</li>
                ))}
              </ul>
            </Card>

            <Card as="section" className="p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-bold text-ink">
                  <User className="h-5 w-5 text-brand-600" /> Travellers
                </h2>
                <button onClick={() => setStep('details')} className="inline-flex items-center gap-1 text-sm font-bold text-brand-700">
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </button>
              </div>
              <ul className="divide-y divide-line">
                {pax.map((p, i) => (
                  <li key={p.key} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <span className="flex items-center gap-3">
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-mist text-xs font-bold text-ink-soft">{i + 1}</span>
                      <span>
                        <span className="block font-bold uppercase tracking-wide text-ink">
                          {p.title} {p.firstName} {p.lastName}
                        </span>
                        <span className="text-xs text-ink-faint">
                          {p.paxType === 'ADULT' ? 'Adult' : 'Child'} · {p.gender === 'MALE' ? 'Male' : 'Female'} · {NAT_LABEL[p.nationality] ?? p.nationality}
                          {p.dateOfBirth ? ` · Born ${fmtDate(p.dateOfBirth, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}
                        </span>
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-4 grid gap-2 rounded-2xl bg-cloud p-4 text-sm ring-1 ring-line sm:grid-cols-3">
                <span className="flex items-center gap-2 font-semibold text-ink">
                  <UserRound className="h-4 w-4 text-ink-faint" /> {contact.name}
                </span>
                <span className="flex items-center gap-2 truncate text-ink-soft">
                  <Mail className="h-4 w-4 text-ink-faint" /> {contact.email}
                </span>
                <span className="flex items-center gap-2 text-ink-soft">
                  <Phone className="h-4 w-4 text-ink-faint" /> {contact.phone}
                </span>
              </div>
            </Card>

            <Card className="space-y-4 p-5 sm:p-6">
              <Checkbox id="agree" checked={agree} onChange={(v) => (setAgree(v), setErrors({}))} invalid={!!errors.agree}>
                I confirm each traveller’s name matches their government ID and I accept the fare rules above. Name changes may not be possible after the ticket is issued.
              </Checkbox>
              {errors.agree && <p className="text-sm font-medium text-rhodo-600">{errors.agree}</p>}
              <div className="flex flex-col-reverse gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-ink-faint">
                  Next: we hold your seat with the airline and you pay <b className="text-ink">{money(total, outbound.currency)}</b>. Nothing is charged yet.
                </p>
                <Button variant="accent" size="lg" loading={submitting} onClick={submit} className={cx('w-full sm:w-auto')}>
                  <Lock className="h-4 w-4" /> {submitting ? 'Holding your seat…' : 'Hold seat & go to payment'}
                </Button>
              </div>
            </Card>
          </div>
          {summary}
        </div>
      )}
    </div>
  );
}
