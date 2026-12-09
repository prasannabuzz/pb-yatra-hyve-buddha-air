import supertest from 'supertest';
import { loadEnv, setEnv, type Env } from '../../src/config/env';
import { buildContext, type AppContext } from '../../src/context';
import { createDb, setDb } from '../../src/db/client';
import { createApp } from '../../src/app';
import { MemoryMailer } from '../../src/integrations/notifications/mailer';
import { resetAirportCache } from '../../src/modules/airports/airports.service';
import { startBuddhaAirStub } from './buddha-air-stub';

export async function createHarness(envOverrides: Record<string, string> = {}) {
  const stub = await startBuddhaAirStub();
  const env: Env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'pglite:memory',
    BUDDHA_AIR_ENV: 'stub',
    BUDDHA_AIR_BASE_URL: stub.url,
    BUDDHA_AIR_USERNAME: 'stub-user',
    BUDDHA_AIR_PASSWORD: 'stub-pass',
    BUDDHA_AIR_AGENCY_ID: 'stub-agency',
    BUDDHA_AIR_TIMEOUT_MS: '1500',
    DEV_PAYMENT_GATEWAY_ENABLED: 'true',
    PAYMENT_GATEWAYS: 'esewa',
    ESEWA_PRODUCT_CODE: 'EPAYTEST',
    ESEWA_SECRET_KEY: 'test-secret',
    JOBS_ENABLED: 'false',
    RATE_LIMIT_ENABLED: 'false',
    PUBLIC_API_URL: 'http://api.test',
    PUBLIC_WEB_URL: 'http://web.test',
    ...envOverrides,
  });
  setEnv(env);
  const handle = await createDb(env.DATABASE_URL);
  await handle.migrate();
  setDb(handle);
  resetAirportCache();
  const mailer = new MemoryMailer();
  const ctx: AppContext = buildContext(env, { mailer });
  await ctx.payments.settings.load();
  const app = createApp(ctx);
  const agent = supertest.agent(app);
  return {
    ctx,
    env,
    app,
    agent,
    stub,
    mailer,
    db: handle.db,
    /** Agent preconfigured with the CSRF header. */
    post: (url: string) => agent.post(url).set('X-Requested-With', 'eyatra'),
    get: (url: string) => agent.get(url),
    close: async () => {
      await stub.close();
      await handle.close();
    },
  };
}

export type Harness = Awaited<ReturnType<typeof createHarness>>;

export const futureDate = (days: number) => new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);

export async function waitFor<T>(fn: () => Promise<T>, ok: (v: T) => boolean, timeoutMs = 8000): Promise<T> {
  const start = Date.now();
  let last: T;
  do {
    last = await fn();
    if (ok(last)) return last;
    await new Promise((r) => setTimeout(r, 50));
  } while (Date.now() - start < timeoutMs);
  return last;
}
