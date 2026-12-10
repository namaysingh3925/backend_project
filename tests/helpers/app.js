import request from 'supertest';
import { createPgliteAdapter } from '../../scripts/lib/pglite.js';
import { app } from '../../src/app.js';
import { setDb } from '../../src/db/index.js';
import { runMigrations } from '../../src/db/migrate.js';
import { setStorage } from '../../src/storage/index.js';
import { MemoryStorage } from '../../src/storage/memory.js';

const TABLES = [
  'submission_files',
  'submissions',
  'assignments',
  'enrollments',
  'courses',
  'refresh_tokens',
  'users',
];

/**
 * Boots a fresh in-process Postgres with the real migration, plugs it (and an in-memory file
 * store) into the app, and returns helpers. Every test file gets its own isolated database.
 */
export async function setupTestApp() {
  const adapter = await createPgliteAdapter();
  await runMigrations(adapter);
  setDb(adapter);

  const storage = new MemoryStorage();
  setStorage(storage);

  return {
    app,
    db: adapter,
    storage,
    api: request(app),
    /** Wipe all rows (keeps the schema) — use between tests that need a clean slate. */
    async reset() {
      await adapter.exec(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`);
      storage.files.clear();
    },
    async teardown() {
      await adapter.close();
    },
  };
}
