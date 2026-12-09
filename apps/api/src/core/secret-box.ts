import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * AES-256-GCM envelope for credentials stored in the database (payment gateway keys).
 * Format: `v1:<iv>:<tag>:<ciphertext>` (base64url). The key is derived from SETTINGS_ENCRYPTION_KEY;
 * changing that key makes stored secrets unreadable (they must be re-entered).
 */
const keyOf = (secret: string) => createHash('sha256').update(`eyatra.settings.v1:${secret}`).digest();

export function encryptSecret(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join(':');
}

/** Returns null when the value cannot be decrypted (wrong key / corrupted) — callers treat that as "not set". */
export function decryptSecret(boxed: string, secret: string): string | null {
  try {
    const [v, iv, tag, ct] = boxed.split(':');
    if (v !== 'v1') return null;
    const d = createDecipheriv('aes-256-gcm', keyOf(secret), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}
