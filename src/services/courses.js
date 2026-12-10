import { coursesRepo } from '../repositories/courses.js';
import { enrollmentsRepo } from '../repositories/enrollments.js';
import { usersRepo } from '../repositories/users.js';
import { ApiError } from '../utils/ApiError.js';

const studentSummary = ({ id, name, email, roll_number }) => ({ id, name, email, roll_number });

async function assertActiveTeacher(teacherId) {
  const teacher = await usersRepo.findActiveTeacher(teacherId);
  if (!teacher) throw ApiError.field('body.teacher_id', 'teacher_id must belong to an active teacher');
}

export const coursesService = {
  async create(user, { code, title, description, teacher_id }) {
    let teacherId = user.id;
    if (user.role === 'teacher') {
      if (teacher_id && teacher_id !== user.id) {
        throw ApiError.forbidden('Teachers can only create courses that they teach', 'FORBIDDEN');
      }
    } else {
      if (!teacher_id) throw ApiError.field('body.teacher_id', 'teacher_id is required when an admin creates a course');
      await assertActiveTeacher(teacher_id);
      teacherId = teacher_id;
    }
    const id = await coursesRepo.create({ code, title, description, teacherId });
    return coursesRepo.findDetailed(id);
  },

  list: (user, query) =>
    coursesRepo.list({
      user,
      search: query.search,
      isArchived: query.is_archived,
      teacherId: query.teacher_id,
      sort: query.sort,
      order: query.order,
      page: query.page,
      limit: query.limit,
    }),

  get: (user, course) => coursesRepo.findDetailed(course.id, { includeDrafts: user.role !== 'student' }),

  async update(user, course, input) {
    if (input.teacher_id !== undefined && input.teacher_id !== course.teacher_id) {
      if (user.role !== 'admin') {
        throw ApiError.forbidden('Only an admin can assign a course to another teacher', 'FORBIDDEN');
      }
      await assertActiveTeacher(input.teacher_id);
    }
    await coursesRepo.update(course.id, {
      code: input.code,
      title: input.title,
      description: input.description,
      is_archived: input.is_archived,
      teacher_id: input.teacher_id,
    });
    return coursesRepo.findDetailed(course.id);
  },

  async remove(course) {
    const assignments = await coursesRepo.assignmentCount(course.id);
    if (assignments > 0) {
      throw ApiError.conflict(
        'This course still has assignments. Delete them first, or archive the course instead.',
        'HAS_DEPENDENCIES',
        { dependencies: { assignments } },
      );
    }
    await coursesRepo.remove(course.id);
  },

  // ---- roster ---------------------------------------------------------------
  listStudents: (course, query) => enrollmentsRepo.listStudents(course.id, query),

  /** Bulk enroll by ids and/or emails. Reports what was enrolled, skipped and not found. */
  async enroll(course, { student_ids = [], emails = [] }) {
    if (course.is_archived) {
      throw ApiError.conflict('Students cannot be enrolled in an archived course', 'COURSE_ARCHIVED');
    }

    const found = await usersRepo.findStudentsByIdsOrEmails(student_ids, emails);
    const foundIds = new Set(found.map((u) => u.id));
    const foundEmails = new Set(found.map((u) => u.email.toLowerCase()));
    const notFound = [
      ...student_ids.filter((id) => !foundIds.has(id)),
      ...emails.filter((e) => !foundEmails.has(e)),
    ];

    const already = new Set(await enrollmentsRepo.findEnrolledIds(course.id, [...foundIds]));
    const toEnroll = found.filter((u) => !already.has(u.id));
    const inserted = new Set(await enrollmentsRepo.enrollMany(course.id, toEnroll.map((u) => u.id)));

    return {
      enrolled: toEnroll.filter((u) => inserted.has(u.id)).map(studentSummary),
      already_enrolled: found.filter((u) => already.has(u.id) || !inserted.has(u.id)).map(studentSummary),
      not_found: notFound,
    };
  },

  async unenroll(course, studentId) {
    const removed = await enrollmentsRepo.remove(course.id, studentId);
    if (!removed) throw ApiError.notFound('This student is not enrolled in the course', 'ENROLLMENT_NOT_FOUND');
  },
};
