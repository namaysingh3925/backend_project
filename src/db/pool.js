import pg from 'pg';
import { config } from '../config/env.js';

// Return numeric/bigint columns as JS numbers instead of strings.
pg.types.setTypeParser(20, (value) => Number.parseInt(value, 10)); // int8 (COUNT, etc.)
pg.types.setTypeParser(1700, (value) => Number.parseFloat(value)); // numeric (points, grades)

const LOCAL_HOST = /@(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i;

function stripSslMode(url) {
  return url.replace(/([?&])sslmode=[^&]*(&|$)/i, (_m, sep, tail) => (tail ? sep : '')).replace(/[?&]$/, '');
}

/**
 * Create the production database adapter: a pg connection pool pointed at Supabase Postgres.
 * Every adapter exposes the same tiny interface used by the repositories:
 *   query(text, params) -> { rows, rowCount }
 *   exec(sql)           -> runs multi-statement SQL (migrations)
 *   transaction(fn)     -> fn(tx) where tx has query/exec; commits or rolls back
 */
export function createPgAdapter(connectionString = config.databaseUrl) {
  if (!connectionString) {
    throw new Error(
      'DATABASE_URL is not set. Copy .env.example to .env and paste your Supabase connection string.',
    );
  }

  const useSsl = config.databaseSsl ?? !LOCAL_HOST.test(connectionString);
  const pool = new pg.Pool({
    // An sslmode in the URL (Supabase/Vercel add ?sslmode=require) would override the ssl option below
    // and make pg reject Supabase's certificate chain, so SSL is configured only through `ssl`.
    connectionString: stripSslMode(connectionString),
    ssl: useSsl ? { rejectUnauthorized: false } : false,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  pool.on('error', (err) => console.error('[db] idle client error:', err.message));

  return {
    kind: 'pg',
    query: (text, params) => pool.query(text, params),
    exec: (sql) => pool.query(sql),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({
          query: (text, params) => client.query(text, params),
          exec: (sql) => client.query(sql),
        });
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          /* connection already broken; nothing else to do */
        }
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}
