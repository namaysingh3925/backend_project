/**
 * npm run dev:local  — run the API on an embedded Postgres, no Supabase account needed.
 *
 *   --memory     start with an empty in-memory database (default: persists in ./.pglite-data)
 *   --no-demo    only create the demo admin (no demo course/students)
 *   --port=5000  change the port (default 4000, or PORT from .env)
 */
// Only config-free modules may be imported statically here: the app config must load AFTER
// startLocalServer() has applied the local defaults (JWT secret, storage driver).
import { DEMO_ACCOUNTS } from './lib/demo-accounts.js';
import { startLocalServer } from './lib/local-server.js';

const args = process.argv.slice(2);
const portArg = args.find((a) => a.startsWith('--port='));
const port = Number(portArg?.split('=')[1] ?? process.env.PORT ?? 4000);

const { close } = await startLocalServer({
  memory: args.includes('--memory'),
  demo: !args.includes('--no-demo'),
  port,
});

const base = `http://localhost:${port}/api/v1`;
console.log(`
  Assignment Submission API — local mode (embedded Postgres)
  ----------------------------------------------------------
  API:     ${base}
  Health:  ${base}/health
  Data:    ${args.includes('--memory') ? 'in memory (reset on restart)' : '.pglite-data/ (kept between runs)'}

  Demo logins (local only — see README "Demo accounts"):
    admin    ${DEMO_ACCOUNTS.admin.email}
    teacher  ${DEMO_ACCOUNTS.teacher.email}
    student  ${DEMO_ACCOUNTS.students[0].email}

  Press Ctrl+C to stop.
`);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await close();
    process.exit(0);
  });
}
