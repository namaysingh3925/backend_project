// Vercel serverless entry: every request is rewritten here (see vercel.json) and handled by Express.
import { app } from '../src/app.js';
import { bootstrap } from '../src/db/bootstrap.js';
import { logger } from '../src/utils/logger.js';

export default async function handler(req, res) {
  try {
    await bootstrap();
  } catch (err) {
    // Keep serving: /health then reports the database as down instead of the whole API failing.
    logger.error('startup (migrations / admin seed) failed:', err.message);
  }
  return app(req, res);
}
