import { PGlite } from '@electric-sql/pglite';

/**
 * In-process Postgres (WASM) that implements the same adapter interface as src/db/pool.js.
 * Used by the automated tests and by `npm run dev:local`. Never used in production.
 *
 * @param {{ dataDir?: string }} [options] dataDir persists data on disk; omit for in-memory.
 */
export async function createPgliteAdapter({ dataDir } = {}) {
  const client = new PGlite({
    dataDir,
    parsers: {
      20: (value) => Number.parseInt(value, 10), // int8
      1700: (value) => Number.parseFloat(value), // numeric
    },
  });
  await client.waitReady;

  const wrap = (target) => ({
    async query(text, params = []) {
      const result = await target.query(text, params);
      // Match pg: rowCount is the rows returned (SELECT) or the rows changed (INSERT/UPDATE/DELETE).
      return { rows: result.rows, rowCount: Math.max(result.affectedRows ?? 0, result.rows.length) };
    },
    async exec(sql) {
      await target.exec(sql);
    },
  });

  return {
    kind: 'pglite',
    ...wrap(client),
    transaction: (fn) => client.transaction((tx) => fn(wrap(tx))),
    close: () => client.close(),
  };
}
