import { createPgAdapter } from './pool.js';

/**
 * The single database handle used by every repository.
 * In production it lazily connects to Supabase Postgres through `pg`.
 * Tests and the local demo swap in an in-process Postgres (PGlite) with `setDb`.
 */
let adapter = null;

export function setDb(next) {
  adapter = next;
}

function current() {
  if (!adapter) adapter = createPgAdapter();
  return adapter;
}

export const db = {
  query: (text, params) => current().query(text, params),
  exec: (sql) => current().exec(sql),
  transaction: (fn) => current().transaction(fn),
  async close() {
    if (adapter) {
      const closing = adapter;
      adapter = null;
      await closing.close();
    }
  },
};
