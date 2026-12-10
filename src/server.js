import { app } from './app.js';
import { config } from './config/env.js';
import { db } from './db/index.js';
import { logger } from './utils/logger.js';

// Fail fast with a helpful message if the database is not reachable.
try {
  await db.query('SELECT 1');
  logger.info('Database connection OK');
} catch (err) {
  console.error('\nCould not connect to the database:', err.message);
  console.error('Check DATABASE_URL in your .env file (see .env.example), then run: npm run db:check\n');
  process.exit(1);
}

const server = app.listen(config.port, () => {
  logger.info(`API running at http://localhost:${config.port}/api/v1  (${config.env})`);
});

async function shutdown(signal) {
  logger.info(`${signal} received, shutting down...`);
  server.close(async () => {
    await db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
