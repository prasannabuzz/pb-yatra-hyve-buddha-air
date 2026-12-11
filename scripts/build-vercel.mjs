import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { execSync } from 'node:child_process';

const run = (cmd, env = {}) => {
  execSync(cmd, { stdio: 'inherit', env: { ...process.env, ...env } });
};

// Always build the API bundle (including dist/vercel.js) so api/index.mjs stays in sync.
run('npm run build --workspace @eyatra/api');
run('npm run build --workspace @eyatra/web');
run('npm run build --workspace @eyatra/admin', { VITE_BASE: '/admin/' });
run('npm run build --workspace @eyatra/cms');

rmSync('dist-vercel', { recursive: true, force: true });
mkdirSync('dist-vercel', { recursive: true });
cpSync('apps/web/dist', 'dist-vercel', { recursive: true });
cpSync('apps/admin/dist', 'dist-vercel/admin', { recursive: true });
cpSync('apps/cms/dist', 'dist-vercel/cms', { recursive: true });
