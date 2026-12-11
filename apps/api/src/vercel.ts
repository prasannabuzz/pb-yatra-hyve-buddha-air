import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Express } from 'express';
import { loadEnv, setEnv } from './config/env';
import { buildContext } from './context';
import { createDb, setDb } from './db/client';
import { createApp } from './app';
import { ensureCmsBootstrapUser, ensureCmsSeed } from './modules/cms/cms-seed';

let appPromise: Promise<Express> | null = null;

async function initApp(): Promise<Express> {
  const env = loadEnv();
  setEnv(env);
  const handle = await createDb(env.DATABASE_URL);
  setDb(handle);
  // Embedded dev DB migrates on boot; Postgres is migrated during build (scripts/build-vercel.mjs) or npm run db:migrate.
  if (handle.kind === 'pglite') await handle.migrate();
  await ensureCmsSeed(handle.db, env);
  if (handle.kind === 'pglite') {
    await ensureCmsBootstrapUser(handle.db, env);
  }
  const ctx = buildContext(env);
  await ctx.payments.settings.load();
  return createApp(ctx);
}

function getApp(): Promise<Express> {
  if (!appPromise) {
    appPromise = initApp().catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (
    req.url === '/sitemap.xml' ||
    req.url?.startsWith('/sitemap.xml?') ||
    req.url?.startsWith('/api/index?__sitemap=1')
  ) {
    req.url = '/api/cms/sitemap.xml';
  }
  const app = await getApp();
  await new Promise<void>((resolve, reject) => {
    res.once('finish', resolve);
    res.once('close', resolve);
    app(req as never, res as never, (err?: unknown) => {
      if (err) reject(err);
      else resolve();
    });
  });
}
