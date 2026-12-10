import { submissionsController as c } from '../controllers/submissions.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { submissionAccess } from '../middleware/guards.js';
import { uploadFiles } from '../middleware/upload.js';
import { validate } from '../middleware/validate.js';
import { idParams } from '../validators/common.js';
import {
  addFilesBody,
  gradeBody,
  listSubmissionsQuery,
  submissionFileParams,
  updateSubmissionBody,
} from '../validators/submissions.js';
import { createRouter } from './registry.js';

const r = createRouter('/submissions');

r.get('/', authenticate, validate({ query: listSubmissionsQuery }), c.list);
r.get('/:id', authenticate, validate({ params: idParams }), submissionAccess('read'), c.get);
r.patch('/:id', authenticate, authorize('student'), validate({ params: idParams, body: updateSubmissionBody }), submissionAccess('owner'), c.update);
r.delete('/:id', authenticate, authorize('admin', 'student'), validate({ params: idParams }), submissionAccess('read'), c.remove);

// Files
r.post('/:id/files', authenticate, authorize('student'), validate({ params: idParams }), submissionAccess('owner'), uploadFiles, validate({ body: addFilesBody }), c.addFiles);
r.get('/:id/files/:fileId', authenticate, validate({ params: submissionFileParams }), submissionAccess('read'), c.download);
r.delete('/:id/files/:fileId', authenticate, authorize('student'), validate({ params: submissionFileParams }), submissionAccess('owner'), c.removeFile);

// Grading
r.patch('/:id/grade', authenticate, authorize('admin', 'teacher'), validate({ params: idParams, body: gradeBody }), submissionAccess('manage'), c.grade);

export default r;
