import { assignmentsService } from '../services/assignments.js';
import { created, noContent, ok, pageMeta } from '../utils/response.js';

export const assignmentsController = {
  create: async (req, res) =>
    created(res, await assignmentsService.create(req.user, req.course, req.valid.body)),

  list: async (req, res) => {
    const { rows, total } = await assignmentsService.list(req.user, req.valid.query);
    ok(res, rows, pageMeta(req.valid.query, total));
  },

  get: async (req, res) => ok(res, await assignmentsService.get(req.user, req.assignment)),

  update: async (req, res) =>
    ok(res, await assignmentsService.update(req.user, req.assignment, req.valid.body)),

  remove: async (req, res) => {
    await assignmentsService.remove(req.assignment);
    noContent(res);
  },

  stats: async (req, res) => ok(res, await assignmentsService.stats(req.assignment)),
};
