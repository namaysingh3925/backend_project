import { createRequire } from 'node:module';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { config } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFound } from './middleware/notFound.js';
import { globalLimiter } from './middleware/rateLimit.js';
import { requestId } from './middleware/requestId.js';
import apiRoutes from './routes/index.js';
import { API_PREFIX } from './routes/registry.js';
import { ok } from './utils/response.js';

const { name, version } = createRequire(import.meta.url)('../package.json');

const corsOptions = {
  origin(origin, callback) {
    // No Origin header = Postman, curl, server-to-server: always allowed.
    const allowed =
      !origin || config.cors.origins.includes('*') || config.cors.origins.includes(origin);
    callback(null, allowed);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
  exposedHeaders: ['X-Request-Id', 'Content-Disposition'],
  maxAge: 600,
};

export function createApp() {
  if (!config.jwt.secret) {
    throw new Error(
      'JWT_ACCESS_SECRET is not set. Add it to .env (see .env.example) — generate one with:\n' +
        '  node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"',
    );
  }

  const app = express();
  app.disable('x-powered-by');
  // Behind Vercel's proxy: use the real client IP (needed for rate limiting).
  if (process.env.VERCEL) app.set('trust proxy', 1);

  app.use(requestId);
  // HTTP access log (one line per request) when LOG_LEVEL is info or debug.
  if (!config.isTest && ['info', 'debug'].includes(config.logLevel)) {
    morgan.token('id', (req) => req.id);
    app.use(
      morgan(
        config.isProd
          ? ':id :remote-addr :method :url :status :res[content-length] - :response-time ms'
          : ':method :url :status :response-time ms - :res[content-length] [:id]',
      ),
    );
  }
  app.use(helmet());
  app.use(cors(corsOptions));
  app.use(globalLimiter);
  app.use(express.json({ limit: '100kb' }));

  app.get('/', (_req, res) =>
    ok(res, { name, version, api: `${API_PREFIX}`, health: `${API_PREFIX}/health` }),
  );

  // API responses are per-user and dynamic: never let a browser or proxy cache them.
  app.use(
    API_PREFIX,
    (_req, res, next) => {
      res.set('Cache-Control', 'no-store');
      next();
    },
    apiRoutes,
  );

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

export const app = createApp();
export default app;
