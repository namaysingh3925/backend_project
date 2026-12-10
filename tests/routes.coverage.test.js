import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import { routeRegistry } from '../src/routes/registry.js';
import { ROLES, accessMatrix } from './access-matrix.js';
import { setupTestApp } from './helpers/app.js';
import { bearer, makeUser } from './helpers/factories.js';

const TESTS_DIR = path.dirname(fileURLToPath(import.meta.url));
const key = ({ method, path: p }) => `${method} ${p}`;

let ctx;
const users = {};

before(async () => {
  ctx = await setupTestApp(); // also imports the app, which fills routeRegistry
  for (const role of ROLES) users[role] = await makeUser({ role });
});
after(() => ctx.teardown());

describe('route coverage guard', () => {
  it('the app exposes exactly the 38 planned endpoints', () => {
    expect(routeRegistry).toHaveLength(38);
  });

  it('every registered route is in the access matrix, and every matrix entry exists', () => {
    const registered = routeRegistry.map(key).sort();
    const documented = accessMatrix.map(key).sort();
    expect(registered).toEqual(documented);
  });

  it('every route has its own describe() block in the test suite', () => {
    const sources = fs
      .readdirSync(TESTS_DIR)
      .filter((f) => f.endsWith('.test.js') && f !== path.basename(fileURLToPath(import.meta.url)))
      .map((f) => fs.readFileSync(path.join(TESTS_DIR, f), 'utf8'))
      .join('\n');

    const missing = routeRegistry
      .map(key)
      .filter((k) => !sources.includes(`describe('${k}'`) && !sources.includes(`describe("${k}"`));
    expect(missing).toEqual([]);
  });
});

describe('role-based access matrix (every endpoint x anonymous + every role)', () => {
  const send = (method, url, user) => {
    let req = ctx.api[method.toLowerCase()](url);
    if (user) req = req.set(bearer(user));
    return ['POST', 'PATCH', 'PUT'].includes(method) ? req.send({}) : req;
  };

  for (const route of accessMatrix) {
    it(`${route.method} ${route.path} -> ${route.roles === 'public' ? 'public' : route.roles.join(', ')}`, async () => {
      // Random (valid) ids: allowed callers get 400/404, never 401/403/5xx.
      const url = route.path.replace(/:\w+/g, () => randomUUID());

      const anonymous = await send(route.method, url);
      if (route.roles === 'public') {
        expect([401, 403]).not.toContain(anonymous.status);
        expect(anonymous.status).toBeLessThan(500);
      } else {
        expect(anonymous.status).toBe(401);
        expect(anonymous.body.error.code).toBe('UNAUTHENTICATED');
      }

      if (route.roles === 'public') return;
      for (const role of ROLES) {
        const res = await send(route.method, url, users[role]);
        if (route.roles.includes(role)) {
          expect({ role, status: res.status }).not.toMatchObject({ status: 401 });
          expect({ role, status: res.status }).not.toMatchObject({ status: 403 });
          expect(res.status).toBeLessThan(500);
        } else {
          expect({ role, status: res.status, code: res.body.error?.code }).toEqual({ role, status: 403, code: 'INSUFFICIENT_ROLE' });
        }
      }
    });
  }
});
