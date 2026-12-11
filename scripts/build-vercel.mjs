import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { execSync } from 'node:child_process';

const run = (cmd, env = {}) => {
  execSync(cmd, { stdio: 'inherit', env: { ...process.env, ...env } });
};

// Always build the API bundle (including dist/vercel.js and dist/db/migrate-cli.js) so api/index.mjs stays in sync.
run('npm run build --workspace @eyatra/api');

// Apply Drizzle migrations automatically during Vercel builds when a shared Postgres DB is configured.
// The Vercel Neon integration exposes the URL as YATRA_HYVE_DATABASE_URL; loadEnv() maps it to DATABASE_URL.
const dbUrl = process.env.DATABASE_URL || process.env.YATRA_HYVE_DATABASE_URL || process.env.YATRA_HYVE_POSTGRES_URL;
if (dbUrl?.startsWith('postgres')) {
  run('node apps/api/dist/db/migrate-cli.js', { DATABASE_URL: dbUrl });
} else if (process.env.VERCEL === '1') {
  console.warn(
    '[build-vercel] Skipping DB migrations: DATABASE_URL is not a postgres:// URL. Serverless functions will use ephemeral /tmp PGlite unless DATABASE_URL is configured.',
  );
}

run('npm run build --workspace @eyatra/web');
run('npm run build --workspace @eyatra/admin', { VITE_BASE: '/admin/' });
run('npm run build --workspace @eyatra/cms');

rmSync('dist-vercel', { recursive: true, force: true });
mkdirSync('dist-vercel', { recursive: true });
cpSync('apps/web/dist', 'dist-vercel', { recursive: true });
cpSync('apps/admin/dist', 'dist-vercel/admin', { recursive: true });
cpSync('apps/cms/dist', 'dist-vercel/cms', { recursive: true });
