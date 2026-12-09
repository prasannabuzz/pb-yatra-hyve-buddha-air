import type { CmsRole, CmsRolePolicy, CmsStatus, CmsType } from '@eyatra/shared';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: any) {
    super(message);
  }
}

/** All CMS management calls go through here (session cookie + CSRF header). */
export async function api<T = any>(method: string, url: string, body?: unknown, init: { raw?: Blob; headers?: Record<string, string> } = {}): Promise<T> {
  const res = await fetch(`/api/cms/admin${url}`, {
    method,
    credentials: 'include',
    headers: {
      'X-Requested-With': 'eyatra',
      ...(init.raw ? { 'Content-Type': init.raw.type || 'application/octet-stream' } : body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
    body: init.raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const json = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/auth/')) window.dispatchEvent(new Event('cms:unauthorized'));
    throw new ApiError(res.status, json?.error?.code ?? 'ERROR', json?.error?.message ?? 'Request failed', json?.error?.details);
  }
  return json as T;
}

export const get = <T = any>(u: string) => api<T>('GET', u);
export const post = <T = any>(u: string, b: unknown = {}) => api<T>('POST', u, b);
export const patch = <T = any>(u: string, b: unknown = {}) => api<T>('PATCH', u, b);
export const del = <T = any>(u: string) => api<T>('DELETE', u);

export interface CmsUser {
  id: string;
  email: string;
  fullName: string;
  role: CmsRole;
  policy: CmsRolePolicy;
}

export type LiveState = 'live' | 'scheduled' | 'upcoming' | 'expired' | 'inactive' | 'not_live';

export interface Entry<D = Record<string, any>> {
  id: string;
  type: CmsType;
  slug: string | null;
  title: string;
  status: CmsStatus;
  data: D;
  publishedData: D | null;
  publishedTitle: string | null;
  publishedSlug: string | null;
  publishedAt: string | null;
  scheduledAt: string | null;
  startsAt: string | null;
  endsAt: string | null;
  displayOrder: number;
  isActive: boolean;
  reviewNote: string | null;
  assignedTo: string | null;
  assignedToName: string | null;
  createdBy: string | null;
  createdByName: string | null;
  updatedBy: string | null;
  updatedByName: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  liveState: LiveState;
  hasUnpublishedChanges: boolean;
  canEdit: boolean;
}

export interface Media {
  id: string;
  url: string;
  srcset: string;
  width: number | null;
  height: number | null;
  alt: string;
  originalName: string;
  mimeType: string;
  size: number;
  folder: string;
  variants: { width: number; key: string; size: number }[];
  createdAt: string;
  updatedAt: string;
  usage?: number;
}

export async function uploadFile(file: File, opts: { folder?: string; alt?: string } = {}) {
  const q = new URLSearchParams({ folder: opts.folder ?? 'general', alt: opts.alt ?? '' });
  return api<{ media: Media }>('POST', `/media?${q}`, undefined, { raw: file, headers: { 'X-File-Name': encodeURIComponent(file.name) } });
}

export async function replaceFile(id: string, file: File) {
  return api<{ media: Media }>('POST', `/media/${id}/replace`, undefined, { raw: file, headers: { 'X-File-Name': encodeURIComponent(file.name) } });
}

/** Open the customer site in preview mode (drafts visible) at `path`. */
export async function previewUrl(path = '/') {
  const r = await post<{ url: string }>('/preview/token', { path });
  return r.url;
}

export const dt = (s: string | null | undefined) => (s ? new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export const ago = (s: string) => {
  const m = Math.round((Date.now() - Date.parse(s)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
};
export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** ISO ↔ <input type="datetime-local"> (local time). */
export const toLocalInput = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);
