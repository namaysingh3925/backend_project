import { Router } from 'express';

export const API_PREFIX = '/api/v1';

/** Every registered endpoint ({ method, path }) — used by docs and by the route-coverage test. */
export const routeRegistry = [];

/**
 * Thin wrapper around express.Router that records each route it registers.
 *   const r = createRouter('/users');
 *   r.get('/:id', authenticate, controller.get);
 * Mount with: api.use(r.base, r.router)
 */
export function createRouter(base) {
  const router = Router();
  const api = { base, router };

  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    api[method] = (path, ...handlers) => {
      routeRegistry.push({
        method: method.toUpperCase(),
        path: `${API_PREFIX}${base}${path === '/' ? '' : path}`,
      });
      router[method](path, ...handlers);
      return api;
    };
  }
  return api;
}
