import { coursesService } from '../services/courses.js';
import { created, noContent, ok, pageMeta } from '../utils/response.js';

export const coursesController = {
  create: async (req, res) => created(res, await coursesService.create(req.user, req.valid.body)),

  list: async (req, res) => {
    const { rows, total } = await coursesService.list(req.user, req.valid.query);
    ok(res, rows, pageMeta(req.valid.query, total));
  },

  get: async (req, res) => ok(res, await coursesService.get(req.user, req.course)),

  update: async (req, res) => ok(res, await coursesService.update(req.user, req.course, req.valid.body)),

  remove: async (req, res) => {
    await coursesService.remove(req.course);
    noContent(res);
  },

  // ---- roster ---------------------------------------------------------------
  listStudents: async (req, res) => {
    const { rows, total } = await coursesService.listStudents(req.course, req.valid.query);
    ok(res, rows, pageMeta(req.valid.query, total));
  },

  enroll: async (req, res) => {
    const result = await coursesService.enroll(req.course, req.valid.body);
    (result.enrolled.length ? created : ok)(res, result);
  },

  unenroll: async (req, res) => {
    await coursesService.unenroll(req.course, req.valid.params.studentId);
    noContent(res);
  },
};
