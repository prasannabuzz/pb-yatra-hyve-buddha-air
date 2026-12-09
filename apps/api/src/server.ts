import { loadEnv, setEnv } from './config/env';
import { buildContext } from './context';
import { createDb, setDb } from './db/client';
import { createApp } from './app';
import { logger } from './core/logger';
import { startJobs } from './modules/jobs/reconciliation.job';
import { ensureCmsBootstrapUser, ensureCmsSeed } from './modules/cms/cms-seed';

async function main() {
  const env = loadEnv();
  setEnv(env);
  const handle = await createDb(env.DATABASE_URL);
  setDb(handle);
  // Embedded dev DB migrates on boot; Postgres is migrated explicitly (npm run db:migrate) in deploy.
  if (handle.kind === 'pglite') await handle.migrate();
  await ensureCmsSeed(handle.db, env);
  // The embedded dev DB is single-process, so create the dev CMS admin here rather than from a second process.
  if (handle.kind === 'pglite') {
    const created = await ensureCmsBootstrapUser(handle.db, env);
    if (created) logger.info({ email: created }, 'Created CMS Super Admin from CMS_BOOTSTRAP_*');
  }
  const ctx = buildContext(env);
  await ctx.payments.settings.load();
  const app = createApp(ctx);
  const stopJobs = startJobs(ctx);
  const server = app.listen(env.PORT, () => {
    logger.info(
      {
        port: env.PORT,
        db: handle.kind,
        airlines: ctx.airlines.all().map((p) => `${p.code}:${p.isConfigured() ? p.environment() : 'NOT CONFIGURED'}`),
        payments: ctx.payments.available().map((g) => g.code),
      },
      'eYatra API listening',
    );
  });
  const shutdown = async () => {
    stopJobs();
    server.close();
    await handle.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((e) => {
  logger.fatal({ err: e }, 'Failed to start');
  // eslint-disable-next-line no-console
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
