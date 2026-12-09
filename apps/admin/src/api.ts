import { formatMoney } from '@eyatra/shared';
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: any) {
    super(message);
  }
}

/** Design preview (/preview/admin) is served by an isolated in-browser mock — never the real API. */
export const isDemo = () => (import.meta.env.DEV || import.meta.env.VITE_DESIGN_PREVIEW === 'true') && typeof window !== 'undefined' && window.location.pathname.startsWith('/preview/');

export async function api<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  if (isDemo()) {
    const { handleAdminDemo } = await import('./demo/admin-mock');
    return handleAdminDemo<T>(method, url, body);
  }
  const res = await fetch(`/api/admin${url}`, {
    method,
    credentials: 'include',
    headers: { 'X-Requested-With': 'eyatra', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/auth/')) window.dispatchEvent(new Event('admin:unauthorized'));
    throw new ApiError(res.status, json?.error?.code ?? 'ERROR', json?.error?.message ?? 'Request failed', json?.error?.details);
  }
  return json as T;
}

export const get = <T = any>(u: string) => api<T>('GET', u);
export const post = <T = any>(u: string, b: unknown = {}) => api<T>('POST', u, b);
export const put = <T = any>(u: string, b: unknown = {}) => api<T>('PUT', u, b);

/** Money in its own currency (NPR by default). NPR and USD are never summed or converted. */
export const npr = (n: number | null | undefined, currency: string = 'NPR') => (n == null ? '—' : formatMoney(Number(n), currency));
export const nprCompact = (n: number | null | undefined) => {
  if (n == null) return '—';
  if (Math.abs(n) >= 1e7) return `NPR ${(n / 1e7).toFixed(2)} Cr`;
  if (Math.abs(n) >= 1e5) return `NPR ${(n / 1e5).toFixed(1)} L`;
  return npr(n);
};
export const dt = (s: string | null | undefined) => (s ? new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export const d = (s: string | null | undefined) => (s ? new Date(s.length === 10 ? `${s}T00:00:00` : s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const ago = (s: string) => {
  const m = Math.round((Date.now() - Date.parse(s)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
};

/** Endpoints the eYatra API doesn't provide yet return 404 in live mode; pages show a clear notice. */
