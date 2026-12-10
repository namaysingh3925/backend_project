import { submissionsService } from '../services/submissions.js';
import { contentDisposition } from '../utils/files.js';
import { created, noContent, ok, pageMeta } from '../utils/response.js';

export const submissionsController = {
  create: async (req, res) =>
    created(res, await submissionsService.create(req.user, req.assignment, req.valid.body, req.files)),

  list: async (req, res) => {
    const { rows, total } = await submissionsService.list(req.user, req.valid.query);
    ok(res, rows, pageMeta(req.valid.query, total));
  },

  get: async (req, res) => ok(res, await submissionsService.get(req.submission)),

  update: async (req, res) => ok(res, await submissionsService.update(req.submission, req.valid.body)),

  remove: async (req, res) => {
    await submissionsService.remove(req.user, req.submission);
    noContent(res);
  },

  addFiles: async (req, res) => created(res, await submissionsService.addFiles(req.submission, req.files)),

  removeFile: async (req, res) => {
    await submissionsService.removeFile(req.submission, req.valid.params.fileId);
    noContent(res);
  },

  download: async (req, res) => {
    const { file, buffer } = await submissionsService.download(req.submission, req.valid.params.fileId);
    res.set({
      'Content-Type': file.mime_type,
      'Content-Length': String(buffer.length),
      'Content-Disposition': contentDisposition(file.original_name),
    });
    res.status(200).end(buffer);
  },

  grade: async (req, res) => ok(res, await submissionsService.grade(req.user, req.submission, req.valid.body)),
};
