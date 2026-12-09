/**
 * Live vs design-preview mode.
 *
 * Everything under /preview/* runs the real UI against an in-browser mock
 * transport (src/demo). Nothing in preview mode reaches the eYatra API, so it
 * can never reserve seats, take payments, issue tickets or cancel bookings.
 */
export const CUSTOMER_PREVIEW_BASE = '/preview/customer';
export const ADMIN_PREVIEW_BASE = '/preview/admin';

/**
 * The design preview is always on in `vite dev`. Production builds include it
 * only when built with VITE_DESIGN_PREVIEW=true (e.g. a staging review site).
 */
export const PREVIEW_ENABLED = import.meta.env.DEV || import.meta.env.VITE_DESIGN_PREVIEW === 'true';

export const isDemo = () => PREVIEW_ENABLED && typeof window !== 'undefined' && window.location.pathname.startsWith('/preview/');

/** Router basename for the current page load. */
export function customerBasename() {
  return PREVIEW_ENABLED && typeof window !== 'undefined' && window.location.pathname.startsWith(CUSTOMER_PREVIEW_BASE) ? CUSTOMER_PREVIEW_BASE : '';
}
