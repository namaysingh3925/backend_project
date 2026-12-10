import { usersService } from '../services/users.js';
import { created, noContent, ok, pageMeta } from '../utils/response.js';

export const usersController = {
  create: async (req, res) => created(res, await usersService.create(req.valid.body)),

  list: async (req, res) => {
    const { rows, total } = await usersService.list(req.valid.query);
    ok(res, rows, pageMeta(req.valid.query, total));
  },

  get: async (req, res) => ok(res, await usersService.get(req.valid.params.id)),

  update: async (req, res) =>
    ok(res, await usersService.update(req.user, req.valid.params.id, req.valid.body)),

  remove: async (req, res) => {
    await usersService.remove(req.user, req.valid.params.id);
    noContent(res);
  },
};
