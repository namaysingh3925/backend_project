import { db } from '../db/index.js';

export const reportsRepo = {
  // ---- gradebook ---------------------------------------------------------------
  async gradebookAssignments(courseId) {
    const { rows } = await db.query(
      `SELECT id, title, due_at, max_points, status FROM assignments
       WHERE course_id = $1 AND status <> 'draft'
       ORDER BY due_at, id`,
      [courseId],
    );
    return rows;
  },

  async gradebookStudents(courseId, onlyStudentId) {
    const params = [courseId];
    let filter = '';
    if (onlyStudentId) {
      params.push(onlyStudentId);
      filter = 'AND u.id = $2';
    }
    const { rows } = await db.query(
      `SELECT u.id, u.name, u.email, u.roll_number
       FROM enrollments e JOIN users u ON u.id = e.student_id
       WHERE e.course_id = $1 ${filter}
       ORDER BY lower(u.name), u.id`,
      params,
    );
    return rows;
  },

  async gradebookSubmissions(courseId, onlyStudentId) {
    const params = [courseId];
    let filter = '';
    if (onlyStudentId) {
      params.push(onlyStudentId);
      filter = 'AND s.student_id = $2';
    }
    const { rows } = await db.query(
      `SELECT s.id, s.assignment_id, s.student_id, s.status, s.grade, (s.submitted_at > a.due_at) AS is_late
       FROM submissions s JOIN assignments a ON a.id = s.assignment_id
       WHERE a.course_id = $1 AND a.status <> 'draft' ${filter}`,
      params,
    );
    return rows;
  },

  // ---- dashboards --------------------------------------------------------------
  async adminCounts() {
    const { rows } = await db.query(`
      SELECT
        (SELECT COUNT(*)::int FROM users)                                     AS users_total,
        (SELECT COUNT(*)::int FROM users WHERE role = 'admin')                AS admins,
        (SELECT COUNT(*)::int FROM users WHERE role = 'teacher')              AS teachers,
        (SELECT COUNT(*)::int FROM users WHERE role = 'student')              AS students,
        (SELECT COUNT(*)::int FROM users WHERE NOT is_active)                 AS inactive_users,
        (SELECT COUNT(*)::int FROM courses)                                   AS courses_total,
        (SELECT COUNT(*)::int FROM courses WHERE is_archived)                 AS courses_archived,
        (SELECT COUNT(*)::int FROM assignments)                               AS assignments_total,
        (SELECT COUNT(*)::int FROM assignments WHERE status = 'draft')        AS assignments_draft,
        (SELECT COUNT(*)::int FROM assignments WHERE status = 'published')    AS assignments_published,
        (SELECT COUNT(*)::int FROM assignments WHERE status = 'closed')       AS assignments_closed,
        (SELECT COUNT(*)::int FROM submissions)                               AS submissions_total,
        (SELECT COUNT(*)::int FROM submissions WHERE status = 'graded')       AS submissions_graded,
        (SELECT COUNT(*)::int FROM submissions WHERE status = 'submitted')    AS submissions_pending
    `);
    return rows[0];
  },

  async teacherCounts(teacherId) {
    const { rows } = await db.query(
      `SELECT
         (SELECT COUNT(*)::int FROM courses WHERE teacher_id = $1)                                   AS courses_total,
         (SELECT COUNT(*)::int FROM courses WHERE teacher_id = $1 AND NOT is_archived)               AS courses_active,
         (SELECT COUNT(DISTINCT e.student_id)::int
            FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE c.teacher_id = $1)          AS students,
         (SELECT COUNT(*)::int FROM assignments a JOIN courses c ON c.id = a.course_id
            WHERE c.teacher_id = $1)                                                                 AS assignments_total,
         (SELECT COUNT(*)::int FROM assignments a JOIN courses c ON c.id = a.course_id
            WHERE c.teacher_id = $1 AND a.status = 'published')                                      AS assignments_published,
         (SELECT COUNT(*)::int FROM submissions s JOIN assignments a ON a.id = s.assignment_id
            JOIN courses c ON c.id = a.course_id WHERE c.teacher_id = $1 AND s.status = 'submitted') AS pending_grading`,
      [teacherId],
    );
    return rows[0];
  },

  async teacherUpcoming(teacherId, now, limit = 5) {
    const { rows } = await db.query(
      `SELECT a.id, a.title, a.due_at,
              json_build_object('id', c.id, 'code', c.code, 'title', c.title) AS course,
              (SELECT COUNT(*)::int FROM submissions s WHERE s.assignment_id = a.id) AS submission_count
       FROM assignments a JOIN courses c ON c.id = a.course_id
       WHERE c.teacher_id = $1 AND a.status = 'published' AND a.due_at > $2
       ORDER BY a.due_at, a.id
       LIMIT $3`,
      [teacherId, now, limit],
    );
    return rows;
  },

  async teacherToGrade(teacherId, limit = 5) {
    const { rows } = await db.query(
      `SELECT s.id, s.submitted_at, (s.submitted_at > a.due_at) AS is_late,
              json_build_object('id', a.id, 'title', a.title) AS assignment,
              json_build_object('id', u.id, 'name', u.name, 'roll_number', u.roll_number) AS student
       FROM submissions s
       JOIN assignments a ON a.id = s.assignment_id
       JOIN courses c     ON c.id = a.course_id
       JOIN users u       ON u.id = s.student_id
       WHERE c.teacher_id = $1 AND s.status = 'submitted'
       ORDER BY s.submitted_at, s.id
       LIMIT $2`,
      [teacherId, limit],
    );
    return rows;
  },

  async studentCounts(studentId, now) {
    const { rows } = await db.query(
      `WITH visible AS (
         SELECT a.id, a.status, a.due_at FROM assignments a
         JOIN enrollments e ON e.course_id = a.course_id AND e.student_id = $1
         WHERE a.status <> 'draft'
       ),
       mine AS (SELECT assignment_id, status FROM submissions WHERE student_id = $1)
       SELECT
         (SELECT COUNT(*)::int FROM enrollments WHERE student_id = $1)                     AS courses,
         (SELECT COUNT(*)::int FROM visible)                                               AS assignments,
         (SELECT COUNT(*)::int FROM visible v JOIN mine m ON m.assignment_id = v.id)       AS submitted,
         (SELECT COUNT(*)::int FROM mine WHERE status = 'graded')                          AS graded,
         (SELECT COUNT(*)::int FROM visible v WHERE v.status = 'published' AND v.due_at > $2
            AND NOT EXISTS (SELECT 1 FROM mine m WHERE m.assignment_id = v.id))            AS pending,
         (SELECT COUNT(*)::int FROM visible v WHERE v.due_at <= $2
            AND NOT EXISTS (SELECT 1 FROM mine m WHERE m.assignment_id = v.id))            AS overdue,
         (SELECT ROUND(AVG(s.grade / a.max_points * 100), 2)
            FROM submissions s JOIN assignments a ON a.id = s.assignment_id
            WHERE s.student_id = $1 AND s.status = 'graded')                               AS average_percentage`,
      [studentId, now],
    );
    return rows[0];
  },

  async studentUpcoming(studentId, now, limit = 5) {
    const { rows } = await db.query(
      `SELECT a.id, a.title, a.due_at, a.max_points,
              json_build_object('id', c.id, 'code', c.code, 'title', c.title) AS course
       FROM assignments a
       JOIN courses c     ON c.id = a.course_id
       JOIN enrollments e ON e.course_id = a.course_id AND e.student_id = $1
       WHERE a.status = 'published' AND a.due_at > $2
         AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.assignment_id = a.id AND s.student_id = $1)
       ORDER BY a.due_at, a.id
       LIMIT $3`,
      [studentId, now, limit],
    );
    return rows;
  },

  async studentRecentGrades(studentId, limit = 5) {
    const { rows } = await db.query(
      `SELECT s.id AS submission_id, s.grade, s.graded_at, a.max_points,
              json_build_object('id', a.id, 'title', a.title) AS assignment,
              json_build_object('id', c.id, 'code', c.code) AS course
       FROM submissions s
       JOIN assignments a ON a.id = s.assignment_id
       JOIN courses c     ON c.id = a.course_id
       WHERE s.student_id = $1 AND s.status = 'graded'
       ORDER BY s.graded_at DESC, s.id
       LIMIT $2`,
      [studentId, limit],
    );
    return rows;
  },
};
