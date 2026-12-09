import { eq } from 'drizzle-orm';
import { loadEnv } from '../config/env';
import { createDb, schema } from './client';
import { hashPassword } from '../modules/auth/auth';
import { ensureCmsBootstrapUser, ensureCmsSeed } from '../modules/cms/cms-seed';

/**
 * Seeds reference data and the bootstrap SUPER_ADMIN.
 * Airports are NOT seeded — they come from the airline Sectors API.
 */
const env = loadEnv();
const h = await createDb(env.DATABASE_URL);
await h.migrate();
await h.db.insert(schema.airlines).values({ code: 'U4', name: 'Buddha Air', providerCode: 'buddha-air' }).onConflictDoNothing();

if (env.ADMIN_BOOTSTRAP_EMAIL && env.ADMIN_BOOTSTRAP_PASSWORD) {
  const email = env.ADMIN_BOOTSTRAP_EMAIL.toLowerCase();
  const [exists] = await h.db.select().from(schema.adminUsers).where(eq(schema.adminUsers.email, email));
  if (!exists) {
    await h.db.insert(schema.adminUsers).values({
      email,
      fullName: 'Super Admin',
      role: 'SUPER_ADMIN',
      passwordHash: await hashPassword(env.ADMIN_BOOTSTRAP_PASSWORD),
    });
    console.log(`Created SUPER_ADMIN ${email}`);
  } else console.log(`Admin ${email} already exists`);
} else {
  console.log('ADMIN_BOOTSTRAP_EMAIL / ADMIN_BOOTSTRAP_PASSWORD not set — no admin created.');
}
await ensureCmsSeed(h.db, env);
const cmsAdmin = await ensureCmsBootstrapUser(h.db, env);
console.log(cmsAdmin ? `Created CMS SUPER_ADMIN ${cmsAdmin}` : 'CMS Super Admin already exists (or no bootstrap credentials set).');
await h.close();
