import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../db/migrations');

/**
 * Apply every *.sql file in db/migrations (in name order) that has not run yet.
 * Each file runs inside its own transaction and is recorded in schema_migrations.
 */
export async function runMigrations(adapter, { dir = DEFAULT_DIR, log = () => {} } = {}) {
  await adapter.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name       text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const { rows } = await adapter.query('SELECT name FROM schema_migrations');
  const done = new Set(rows.map((r) => r.name));

  const applied = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = await fs.readFile(path.join(dir, file), 'utf8');
    await adapter.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
    });
    applied.push(file);
    log(`applied ${file}`);
  }
  return applied;
}
