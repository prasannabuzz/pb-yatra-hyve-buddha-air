import { createHash } from 'node:crypto';
import { env } from '../../config/env';

/**
 * In-process cache for public CMS responses. Every publish, unpublish, schedule
 * promotion or live display change bumps the generation, which empties it at once
 * on this instance; other instances converge within CMS_CACHE_SECONDS.
 */
let generation = 0;
const store = new Map<string, { at: number; gen: number; body: unknown; etag: string }>();

export function bustCmsCache() {
  generation++;
  store.clear();
}

export const cacheGeneration = () => generation;

export async function cached<T>(key: string, load: () => Promise<T>): Promise<{ body: T; etag: string }> {
  const ttl = env().CMS_CACHE_SECONDS * 1000;
  const hit = store.get(key);
  if (hit && hit.gen === generation && Date.now() - hit.at < ttl) return { body: hit.body as T, etag: hit.etag };
  const gen = generation;
  const body = await load();
  const etag = `W/"${createHash('sha1').update(JSON.stringify(body)).digest('base64url').slice(0, 22)}"`;
  if (ttl > 0 && gen === generation) store.set(key, { at: Date.now(), gen, body, etag });
  return { body, etag };
}
