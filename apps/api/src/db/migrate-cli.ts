import { loadEnv } from '../config/env';
import { createDb } from './client';

const env = loadEnv();
const h = await createDb(env.DATABASE_URL);
await h.migrate();
await h.close();
console.log(`Migrations applied (${h.kind}).`);
