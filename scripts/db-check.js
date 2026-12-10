/** npm run db:check — verify the Supabase connection, schema, RLS and (optionally) Storage. */
import { config } from '../src/config/env.js';
import { createPgAdapter } from '../src/db/pool.js';

const TABLES = ['users', 'refresh_tokens', 'courses', 'enrollments', 'assignments', 'submissions', 'submission_files'];

function explain(err) {
  const msg = String(err.message);
  if (err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN') return 'Host not found: check the host part of DATABASE_URL.';
  if (err.code === '28P01') return 'Wrong database password (URL-encode special characters such as @ # %).';
  if (['ETIMEDOUT', 'ENETUNREACH', 'EHOSTUNREACH'].includes(err.code) || /timeout/i.test(msg)) {
    return 'Connection timed out. If you used the direct host db.<ref>.supabase.co (IPv6 only), use the "Transaction pooler" or "Session pooler" string from Supabase -> Connect instead.';
  }
  if (/tenant or user not found/i.test(msg)) return 'Pooler user should look like postgres.<project-ref> — copy the string from Supabase -> Connect.';
  if (/certificate/i.test(msg)) return 'SSL problem: try DATABASE_SSL=true (or false for a local Postgres).';
  return msg;
}

let adapter;
let ok = true;
try {
  adapter = createPgAdapter();
  const { rows } = await adapter.query('SELECT current_database() AS db, version() AS version, now() AS now');
  console.log(`✔ Connected to "${rows[0].db}" — ${rows[0].version.split(',')[0]}`);

  const tables = await adapter.query(
    `SELECT c.relname AS name, c.relrowsecurity AS rls
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = ANY($1)`,
    [TABLES],
  );
  const found = new Map(tables.rows.map((t) => [t.name, t.rls]));
  const missing = TABLES.filter((t) => !found.has(t));
  if (missing.length) {
    ok = false;
    console.log(`✖ Missing tables: ${missing.join(', ')} — run: npm run db:migrate`);
  } else {
    console.log(`✔ All ${TABLES.length} tables exist`);
    const noRls = TABLES.filter((t) => !found.get(t));
    console.log(noRls.length ? `⚠ RLS disabled on: ${noRls.join(', ')}` : '✔ Row Level Security enabled on every table');
    const counts = await adapter.query(
      `SELECT (SELECT COUNT(*)::int FROM users) AS users, (SELECT COUNT(*)::int FROM users WHERE role = 'admin') AS admins,
              (SELECT COUNT(*)::int FROM courses) AS courses, (SELECT COUNT(*)::int FROM submissions) AS submissions`,
    );
    const c = counts.rows[0];
    console.log(`✔ Data: ${c.users} users (${c.admins} admin), ${c.courses} courses, ${c.submissions} submissions`);
    if (c.admins === 0) console.log('⚠ No admin yet — set ADMIN_EMAIL / ADMIN_PASSWORD in .env and run: npm run db:seed');
  }
} catch (err) {
  ok = false;
  console.error(`✖ Database check failed: ${explain(err)}`);
} finally {
  await adapter?.close();
}

if (config.storage.supabaseUrl && config.storage.serviceRoleKey) {
  try {
    const { createSupabaseStorage } = await import('../src/storage/supabase.js');
    await createSupabaseStorage().ensureBucket();
    console.log(`✔ Supabase Storage reachable — bucket "${config.storage.bucket}" is ready`);
  } catch (err) {
    ok = false;
    console.error(`✖ Supabase Storage check failed: ${err.message}`);
  }
} else {
  console.log('• Supabase Storage not configured — uploads are saved to the local .uploads folder');
}

process.exitCode = ok ? 0 : 1;
