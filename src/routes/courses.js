import { assignmentsController } from '../controllers/assignments.js';
import { coursesController as c } from '../controllers/courses.js';
import { reportsController } from '../controllers/reports.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { courseAccess } from '../middleware/guards.js';
import { validate } from '../middleware/validate.js';
import { createAssignmentBody } from '../validators/assignments.js';
import { idParams } from '../validators/common.js';
import {
  courseStudentParams,
  createCourseBody,
  enrollBody,
  listCoursesQuery,
  rosterQuery,
  updateCourseBody,
} from '../validators/courses.js';
import { createRouter } from './registry.js';

const r = createRouter('/courses');
const staff = authorize('admin', 'teacher');

// Courses (CRUD)
r.post('/', authenticate, staff, validate({ body: createCourseBody }), c.create);
r.get('/', authenticate, validate({ query: listCoursesQuery }), c.list);
r.get('/:id', authenticate, validate({ params: idParams }), courseAccess('read'), c.get);
r.patch('/:id', authenticate, staff, validate({ params: idParams, body: updateCourseBody }), courseAccess('manage'), c.update);
r.delete('/:id', authenticate, staff, validate({ params: idParams }), courseAccess('manage'), c.remove);

// Roster (enrollments)
r.get('/:id/students', authenticate, staff, validate({ params: idParams, query: rosterQuery }), courseAccess('manage'), c.listStudents);
r.post('/:id/students', authenticate, staff, validate({ params: idParams, body: enrollBody }), courseAccess('manage'), c.enroll);
r.delete('/:id/students/:studentId', authenticate, staff, validate({ params: courseStudentParams }), courseAccess('manage'), c.unenroll);

// Assignments are created inside a course
r.post(
  '/:id/assignments',
  authenticate,
  staff,
  validate({ params: idParams, body: createAssignmentBody }),
  courseAccess('manage'),
  assignmentsController.create,
);

// Gradebook: staff see every student, a student sees only their own row
r.get('/:id/gradebook', authenticate, validate({ params: idParams }), courseAccess('read'), reportsController.gradebook);

export default r;
