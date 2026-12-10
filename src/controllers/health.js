import { createRequire } from 'node:module';
import { db } from '../db/index.js';
import { logger } from '../utils/logger.js';

const { version } = createRequire(import.meta.url)('../../package.json');

export const healthController = {
  async check(_req, res) {
    let database = 'up';
    try {
      await db.query('SELECT 1');
    } catch (err) {
      database = 'down';
      logger.error('health check: database unreachable', err.message);
    }

    const healthy = database === 'up';
    res.status(healthy ? 200 : 503).json({
      success: healthy,
      data: {
        status: healthy ? 'ok' : 'degraded',
        database,
        version,
        uptime_seconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      },
    });
  },
};
