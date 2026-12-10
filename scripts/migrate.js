/** npm run db:migrate — apply db/migrations/*.sql to the database in DATABASE_URL (Supabase). */
import { createPgAdapter } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';

let adapter;
try {
  adapter = createPgAdapter();
  const applied = await runMigrations(adapter, { log: (m) => console.log(`  ✔ ${m}`) });
  console.log(applied.length ? `Done: ${applied.length} migration(s) applied.` : 'Database is already up to date.');
} catch (err) {
  console.error('Migration failed:', err.message);
  console.error('Tip: run `npm run db:check` to diagnose the connection.');
  process.exitCode = 1;
} finally {
  await adapter?.close();
}
