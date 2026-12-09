/**
 * Masks secrets and passenger PII before anything is logged or stored in api_transactions.
 */
const SECRET_KEYS = /^(password|pass|secret|secret_key|token|authorization|x-signature|signature|api_key|apikey|cookie|set-cookie|client_secret|private_key|access_token|webhook_secret|stripe-signature)$/i;
const CREDENTIAL_KEYS = /^(username|agency_id)$/i;
const PII_KEYS =
  /^(first_name|last_name|firstname|lastname|contact_name|name|full_name|mobile_no|contact_phone|phone|mobile|email|contact_email|pan_no|royal_club_card_number|date_of_birth|dob|passport.*)$/i;

export function maskValue(value: string): string {
  if (value.length <= 2) return '*'.repeat(value.length);
  if (value.includes('@')) {
    const [user, domain] = value.split('@');
    return `${user.slice(0, 1)}***@${domain}`;
  }
  return `${value.slice(0, 1)}${'*'.repeat(Math.min(value.length - 2, 6))}${value.slice(-1)}`;
}

export function maskDeep<T>(input: T, depth = 0): T {
  if (depth > 12 || input === null || input === undefined) return input;
  if (Array.isArray(input)) return input.map((v) => maskDeep(v, depth + 1)) as T;
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (SECRET_KEYS.test(k)) out[k] = v == null || v === '' ? v : '[REDACTED]';
      else if ((CREDENTIAL_KEYS.test(k) || PII_KEYS.test(k)) && typeof v === 'string' && v)
        out[k] = maskValue(v);
      else out[k] = maskDeep(v, depth + 1);
    }
    return out as T;
  }
  return input;
}

export function maskHeaders(h: Record<string, string>): Record<string, string> {
  return maskDeep(h);
}
