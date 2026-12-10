import { assignmentsRepo } from '../repositories/assignments.js';
import { coursesRepo } from '../repositories/courses.js';
import { submissionsRepo } from '../repositories/submissions.js';
import { assertCourseAccess } from '../services/access.js';
import { ApiError } from '../utils/ApiError.js';

const paramOf = (req, name) => req.valid?.params?.[name] ?? req.params[name];

/**
 * Resource guards: load the resource named in the URL, check the caller may use it, and attach it to
 * the request (req.course / req.assignment / req.submission). They run after authenticate,
 * authorize and validate.
 */

/** courseAccess('read' | 'manage') for routes like /courses/:id */
export const courseAccess = (level, param = 'id') => async (req, _res, next) => {
  const course = await coursesRepo.findRaw(paramOf(req, param));
  if (!course) throw ApiError.notFound('Course not found', 'COURSE_NOT_FOUND');
  await assertCourseAccess(req.user, course, level);
  req.course = course;
  next();
};

/** assignmentAccess('read' | 'manage') for routes like /assignments/:id. Students never see drafts. */
export const assignmentAccess = (level, param = 'id') => async (req, _res, next) => {
  const assignment = await assignmentsRepo.findRaw(paramOf(req, param));
  if (!assignment) throw ApiError.notFound('Assignment not found', 'ASSIGNMENT_NOT_FOUND');

  const course = { id: assignment.course_id, teacher_id: assignment.teacher_id, is_archived: assignment.course_archived };
  await assertCourseAccess(req.user, course, level);
  if (req.user.role === 'student' && assignment.status === 'draft') {
    throw ApiError.notFound('Assignment not found', 'ASSIGNMENT_NOT_FOUND');
  }

  req.assignment = assignment;
  req.course = course;
  next();
};

/**
 * submissionAccess(level) for routes like /submissions/:id
 *   'read'   -> admin, the course's teacher, or the student who owns it
 *   'manage' -> admin or the course's teacher (grading)
 *   'owner'  -> only the student who owns it (editing their work)
 */
export const submissionAccess = (level, param = 'id') => async (req, _res, next) => {
  const submission = await submissionsRepo.findRaw(paramOf(req, param));
  if (!submission) throw ApiError.notFound('Submission not found', 'SUBMISSION_NOT_FOUND');

  const { user } = req;
  const isOwner = user.role === 'student' && submission.student_id === user.id;
  const isCourseTeacher = user.role === 'teacher' && submission.teacher_id === user.id;
  const isAdmin = user.role === 'admin';

  const allowed = {
    read: isAdmin || isCourseTeacher || isOwner,
    manage: isAdmin || isCourseTeacher,
    owner: isOwner,
  }[level];

  if (!allowed) {
    throw ApiError.forbidden(
      user.role === 'teacher' ? 'You are not the teacher of this course' : 'You do not have access to this submission',
      user.role === 'teacher' ? 'NOT_COURSE_TEACHER' : 'NOT_SUBMISSION_OWNER',
    );
  }

  req.submission = submission;
  next();
};
