/**
 * npm run db:seed        — create the first admin from ADMIN_NAME / ADMIN_EMAIL / ADMIN_PASSWORD (.env)
 * npm run db:seed:demo   — also create the demo teacher, students and course (never in production)
 */
import { config } from '../src/config/env.js';
import { db } from '../src/db/index.js';
import { email, name, password } from '../src/validators/common.js';
import { ensureUser, seedDemo } from './lib/seed.js';

const withDemo = process.argv.includes('--demo');

try {
  const admin = {
    name: name.parse(process.env.ADMIN_NAME || 'System Admin'),
    email: email.parse(process.env.ADMIN_EMAIL ?? ''),
    password: password.parse(process.env.ADMIN_PASSWORD ?? ''),
    role: 'admin',
  };
  const { created } = await ensureUser(admin);
  console.log(created ? `✔ Admin created: ${admin.email}` : `• Admin already exists: ${admin.email}`);

  if (withDemo) {
    if (config.isProd) throw new Error('Refusing to load demo data with NODE_ENV=production');
    // The README demo passwords are public: a remote database must use DEMO_PASSWORD instead.
    const isLocalDb = /@(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i.test(config.databaseUrl ?? '');
    const demoPassword = process.env.DEMO_PASSWORD || undefined;
    if (!isLocalDb && !demoPassword) {
      throw new Error('Set DEMO_PASSWORD in .env before loading demo data into a remote database (the README demo passwords are public).');
    }
    if (demoPassword) password.parse(demoPassword);
    await seedDemo({ password: demoPassword });
    if (demoPassword) console.log('Demo teacher and students use DEMO_PASSWORD from .env.');
  }
} catch (err) {
  if (err.issues) {
    console.error('Set a valid ADMIN_EMAIL and ADMIN_PASSWORD (8+ chars, a letter and a number) in .env');
    for (const issue of err.issues) console.error(`  - ${issue.message}`);
  } else {
    console.error('Seeding failed:', err.message);
  }
  process.exitCode = 1;
} finally {
  await db.close();
}
