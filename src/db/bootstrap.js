import { config } from '../config/env.js';
import { usersRepo } from '../repositories/users.js';
import { hashPassword } from '../utils/crypto.js';
import { logger } from '../utils/logger.js';
import { db } from './index.js';
import { runMigrations } from './migrate.js';

let ready = null;

/**
 * One-time setup for a deployed instance (Vercel): apply pending migrations and create the first
 * admin from ADMIN_EMAIL / ADMIN_PASSWORD if no account with that email exists. Safe to run on every
 * cold start; on failure it is retried on the next request.
 */
export function bootstrap() {
  ready ??= (async () => {
    const applied = await runMigrations(db);
    if (applied.length) logger.info(`migrations applied: ${applied.join(', ')}`);

    const { name, email, password } = config.admin;
    if (email && password && !(await usersRepo.findByEmailWithHash(email))) {
      await usersRepo.create({
        name: name || 'System Admin',
        email: email.trim().toLowerCase(),
        passwordHash: await hashPassword(password),
        role: 'admin',
      });
      logger.info(`admin account created: ${email}`);
    }
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}
