import { assignmentsController as c } from '../controllers/assignments.js';
import { submissionsController } from '../controllers/submissions.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { assignmentAccess } from '../middleware/guards.js';
import { uploadFiles } from '../middleware/upload.js';
import { validate } from '../middleware/validate.js';
import { listAssignmentsQuery, updateAssignmentBody } from '../validators/assignments.js';
import { idParams } from '../validators/common.js';
import { createSubmissionBody } from '../validators/submissions.js';
import { createRouter } from './registry.js';

const r = createRouter('/assignments');
const staff = authorize('admin', 'teacher');

r.get('/', authenticate, validate({ query: listAssignmentsQuery }), c.list);
r.get('/:id', authenticate, validate({ params: idParams }), assignmentAccess('read'), c.get);
r.patch('/:id', authenticate, staff, validate({ params: idParams, body: updateAssignmentBody }), assignmentAccess('manage'), c.update);
r.delete('/:id', authenticate, staff, validate({ params: idParams }), assignmentAccess('manage'), c.remove);
r.get('/:id/stats', authenticate, staff, validate({ params: idParams }), assignmentAccess('manage'), c.stats);

// A student submits work for an assignment (JSON or multipart/form-data with up to N "files").
// Access is checked BEFORE the upload is parsed, so unauthorised requests never buffer files.
r.post(
  '/:id/submissions',
  authenticate,
  authorize('student'),
  validate({ params: idParams }),
  assignmentAccess('read'),
  uploadFiles,
  validate({ body: createSubmissionBody }),
  submissionsController.create,
);

export default r;
