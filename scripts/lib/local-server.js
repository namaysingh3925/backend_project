import dotenv from 'dotenv';

/**
 * Start the real Express app on an embedded Postgres (PGlite) — no Supabase or Docker needed.
 * Environment defaults are applied BEFORE the app modules load (config is read at import time).
 *
 * @param {object} opts
 * @param {boolean} [opts.memory]  in-memory database (fresh every start) instead of ./.pglite-data
 * @param {number}  [opts.port]    0 = pick a free port
 * @param {boolean} [opts.demo]    also load the demo course / students
 * @param {'local'|'memory'} [opts.storage]
 */
export async function startLocalServer({ memory = false, port = 4000, demo = true, storage = 'local' } = {}) {
  dotenv.config({ quiet: true });
  process.env.NODE_ENV ??= 'development';
  process.env.JWT_ACCESS_SECRET ??= 'local-dev-only-secret-local-dev-only-secret-0000';
  process.env.STORAGE_DRIVER = storage;

  const { createPgliteAdapter } = await import('./pglite.js');
  const { runMigrations } = await import('../../src/db/migrate.js');
  const { setDb, db } = await import('../../src/db/index.js');
  const { DEMO_ACCOUNTS, ensureUser, seedDemo } = await import('./seed.js');

  const adapter = await createPgliteAdapter({ dataDir: memory ? undefined : '.pglite-data' });
  await runMigrations(adapter);
  setDb(adapter);

  await ensureUser(DEMO_ACCOUNTS.admin);
  if (demo) await seedDemo({ log: () => {} });

  const { app } = await import('../../src/app.js');
  // No host argument: listen on IPv4 and IPv6, so both http://localhost and http://127.0.0.1 work.
  const server = await new Promise((resolve) => {
    const s = app.listen(port, () => resolve(s));
  });

  return {
    server,
    port: server.address().port,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await db.close();
    },
  };
}
