import { db } from '../db/index.js';
import { Where, containsPattern, paginate } from '../utils/sql.js';

export const enrollmentsRepo = {
  async isEnrolled(courseId, studentId, ex = db) {
    const { rowCount } = await ex.query(
      'SELECT 1 FROM enrollments WHERE course_id = $1 AND student_id = $2',
      [courseId, studentId],
    );
    return rowCount > 0;
  },

  async listStudents(courseId, { search, page, limit }) {
    const where = new Where().add('e.course_id = ?', courseId);
    if (search) {
      const p = containsPattern(search);
      where.add(
        `(u.name ILIKE ? ESCAPE '\\' OR u.email ILIKE ? ESCAPE '\\' OR COALESCE(u.roll_number, '') ILIKE ? ESCAPE '\\')`,
        p,
        p,
        p,
      );
    }
    return paginate({
      select: 'u.id, u.name, u.email, u.roll_number, u.is_active, e.enrolled_at',
      from: 'enrollments e JOIN users u ON u.id = e.student_id',
      where,
      order: 'lower(u.name) ASC, u.id ASC',
      page,
      limit,
    });
  },

  async findEnrolledIds(courseId, studentIds, ex = db) {
    if (!studentIds.length) return [];
    const { rows } = await ex.query(
      'SELECT student_id FROM enrollments WHERE course_id = $1 AND student_id = ANY($2::uuid[])',
      [courseId, studentIds],
    );
    return rows.map((r) => r.student_id);
  },

  async enrollMany(courseId, studentIds, ex = db) {
    if (!studentIds.length) return [];
    const { rows } = await ex.query(
      `INSERT INTO enrollments (course_id, student_id)
       SELECT $1, unnest($2::uuid[])
       ON CONFLICT (course_id, student_id) DO NOTHING
       RETURNING student_id`,
      [courseId, studentIds],
    );
    return rows.map((r) => r.student_id);
  },

  async remove(courseId, studentId, ex = db) {
    const { rowCount } = await ex.query(
      'DELETE FROM enrollments WHERE course_id = $1 AND student_id = $2',
      [courseId, studentId],
    );
    return rowCount > 0;
  },
};
