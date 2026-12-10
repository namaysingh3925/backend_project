import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import express from 'express';
import request from 'supertest';
import { setDb } from '../src/db/index.js';
import { createLimiter } from '../src/middleware/rateLimit.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { requestId } from '../src/middleware/requestId.js';
import { setupTestApp } from './helpers/app.js';
import { expectError } from './helpers/factories.js';

let ctx;
before(async () => {
  ctx = await setupTestApp();
});
after(() => ctx.teardown());

describe('GET /api/v1/health', () => {
  it('reports ok when the database is reachable', async () => {
    const res = await ctx.api.get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({ status: 'ok', database: 'up' });
    expect(res.body.data.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(res.body.data.timestamp).toBeTruthy();
  });

  it('is public (no token required)', async () => {
    const res = await ctx.api.get('/api/v1/health');
    expect(res.status).toBe(200);
  });

  it('returns 503 "degraded" when the database is down', async () => {
    setDb({
      query: async () => {
        throw new Error('connection refused');
      },
      exec: async () => {},
      transaction: async () => {},
      close: async () => {},
    });
    try {
      const res = await ctx.api.get('/api/v1/health');
      expect(res.status).toBe(503);
      expect(res.body.success).toBe(false);
      expect(res.body.data).toMatchObject({ status: 'degraded', database: 'down' });
    } finally {
      setDb(ctx.db);
    }
  });
});

describe('GET / (API root)', () => {
  it('returns basic API info', async () => {
    const res = await ctx.api.get('/');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ api: '/api/v1', health: '/api/v1/health' });
  });
});

describe('error handling', () => {
  it('returns a JSON 404 for unknown routes', async () => {
    const res = await ctx.api.get('/api/v1/does-not-exist');
    expectError(res, 404, 'ROUTE_NOT_FOUND');
  });

  it('returns 400 INVALID_JSON for a malformed JSON body', async () => {
    const res = await ctx.api
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "a@b.com", ');
    expectError(res, 400, 'INVALID_JSON');
  });

  it('returns 413 PAYLOAD_TOO_LARGE when the JSON body exceeds 100kb', async () => {
    const res = await ctx.api
      .post('/api/v1/auth/login')
      .send({ email: 'a@b.com', password: 'x'.repeat(150 * 1024) });
    expectError(res, 413, 'PAYLOAD_TOO_LARGE');
  });

  it('never leaks internals on unexpected errors (500)', async () => {
    const app = express();
    app.use(requestId);
    app.get('/boom', () => {
      throw new Error('secret database password is hunter2');
    });
    app.use(errorHandler);
    const res = await request(app).get('/boom');
    const error = expectError(res, 500, 'INTERNAL_ERROR');
    expect(JSON.stringify(error)).not.toContain('hunter2');
  });
});

describe('security & transport middleware', () => {
  it('sets helmet security headers and hides x-powered-by', async () => {
    const res = await ctx.api.get('/api/v1/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['strict-transport-security']).toBeTruthy();
  });

  it('disables caching for API responses', async () => {
    const res = await ctx.api.get('/api/v1/health');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('generates a request id and includes it in error responses', async () => {
    const res = await ctx.api.get('/api/v1/nope');
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('echoes a safe client-supplied request id and replaces an unsafe one', async () => {
    const good = await ctx.api.get('/api/v1/health').set('X-Request-Id', 'trace-12345678');
    expect(good.headers['x-request-id']).toBe('trace-12345678');
    const bad = await ctx.api.get('/api/v1/health').set('X-Request-Id', 'bad id\twith spaces');
    expect(bad.headers['x-request-id']).not.toBe('bad id\twith spaces');
  });

  it('allows an allow-listed CORS origin and answers preflight requests', async () => {
    const res = await ctx.api
      .options('/api/v1/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-headers']).toMatch(/authorization/i);
  });

  it('does not send CORS headers to an origin that is not allow-listed', async () => {
    const res = await ctx.api.get('/api/v1/health').set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('rate limiter middleware', () => {
  it('returns 429 RATE_LIMITED in the standard error format after the limit', async () => {
    const app = express();
    app.use(requestId);
    app.use(createLimiter({ windowMs: 60_000, limit: 3, enabled: true }));
    app.get('/ping', (_req, res) => res.json({ ok: true }));
    app.use(errorHandler);

    for (let i = 0; i < 3; i += 1) {
      const res = await request(app).get('/ping');
      expect(res.status).toBe(200);
    }
    const blocked = await request(app).get('/ping');
    expectError(blocked, 429, 'RATE_LIMITED');
    expect(blocked.headers['ratelimit-limit'] ?? blocked.headers.ratelimit).toBeTruthy();
  });

  it('can be switched off', async () => {
    const app = express();
    app.use(createLimiter({ windowMs: 60_000, limit: 1, enabled: false }));
    app.get('/ping', (_req, res) => res.json({ ok: true }));
    for (let i = 0; i < 5; i += 1) {
      expect((await request(app).get('/ping')).status).toBe(200);
    }
  });
});
