export const npr = (n: number) => `NPR ${n.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export function fmtDate(d: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) {
  return new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', opts);
}

export function fmtDuration(min: number | null) {
  if (!min) return null;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h}h ${m ? `${m}m` : ''}`.trim() : `${m}m`;
}

/** Today's date in Nepal (UTC+5:45). */
export const nepalToday = () => new Date(Date.now() + 5.75 * 3600_000).toISOString().slice(0, 10);

export const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

export function newIdempotencyKey() {
  return crypto.randomUUID();
}
