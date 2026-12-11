import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema';
import { logger } from '../core/logger';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
/** A db handle or an open transaction. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0] | Db;

// src/db → ../../drizzle ; dist → ../drizzle
const here = path.dirname(fileURLToPath(import.meta.url));

interface Handle {
  db: Db;
  close: () => Promise<void>;
  migrate: () => Promise<void>;
  kind: 'postgres' | 'pglite';
}

async function resolveMigrationsDir(): Promise<string> {
  const fs = await import('node:fs');
  for (const p of [
    path.resolve(here, '../../drizzle'),
    path.resolve(here, '../drizzle'),
    path.resolve(process.cwd(), 'drizzle'),
    path.resolve(process.cwd(), 'apps/api/drizzle'),
  ]) {
    if (fs.existsSync(path.join(p, 'meta', '_journal.json'))) return p;
  }
  throw new Error('Migrations folder not found (expected apps/api/drizzle)');
}

export async function createDb(url: string | undefined): Promise<Handle> {
  if (url && url.startsWith('postgres')) {
    const { Pool } = await import('pg');
    const { drizzle } = await import('drizzle-orm/node-postgres');
    const { migrate } = await import('drizzle-orm/node-postgres/migrator');
    const pool = new Pool({ connectionString: url, max: process.env.VERCEL === '1' ? 5 : 10 });
    const db = drizzle(pool, { schema }) as unknown as Db;
    return {
      db,
      kind: 'postgres',
      close: () => pool.end(),
      migrate: async () => migrate(db as never, { migrationsFolder: await resolveMigrationsDir() }),
    };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  const { migrate } = await import('drizzle-orm/pglite/migrator');
  const defaultPglite = process.env.VERCEL === '1' ? 'pglite:/tmp/eyatra-pglite' : 'pglite:.data/pglite';
  const target = !url || url === 'pglite:' ? defaultPglite : url;
  const dataDir = target === 'pglite:memory' ? undefined : path.resolve(process.cwd(), target.replace(/^pglite:/, ''));
  logger.info({ dataDir: dataDir ?? 'memory' }, 'Using embedded PGlite database (development only)');
  if (dataDir) (await import('node:fs')).mkdirSync(path.dirname(dataDir), { recursive: true });
  const client = new PGlite(dataDir);
  const db = drizzle(client, { schema }) as unknown as Db;
  return {
    db,
    kind: 'pglite',
    close: () => client.close(),
    migrate: async () => migrate(db as never, { migrationsFolder: await resolveMigrationsDir() }),
  };
}

let current: Handle | null = null;
export function setDb(h: Handle) {
  current = h;
}
export function db(): Db {
  if (!current) throw new Error('Database not initialised');
  return current.db;
}
export { schema };
