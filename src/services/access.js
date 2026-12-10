import { enrollmentsRepo } from '../repositories/enrollments.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * Resource-level authorization (the second layer after role checks).
 *   level 'read'   -> admin, the course's teacher, or an enrolled student
 *   level 'manage' -> admin or the course's teacher
 */
export async function assertCourseAccess(user, course, level) {
  if (user.role === 'admin') return;

  if (user.role === 'teacher') {
    if (course.teacher_id === user.id) return;
    throw ApiError.forbidden('You are not the teacher of this course', 'NOT_COURSE_TEACHER');
  }

  if (user.role === 'student' && level === 'read') {
    if (await enrollmentsRepo.isEnrolled(course.id, user.id)) return;
    throw ApiError.forbidden('You are not enrolled in this course', 'NOT_ENROLLED');
  }

  throw ApiError.forbidden();
}
