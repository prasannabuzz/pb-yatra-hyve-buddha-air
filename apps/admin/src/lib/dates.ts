/** Date helpers in Nepal time (UTC+5:45). */
export const todayNPT = () => new Date(Date.now() + 5.75 * 3600_000).toISOString().slice(0, 10);
export const addDaysISO = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
