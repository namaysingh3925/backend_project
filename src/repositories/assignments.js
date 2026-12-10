import { db } from '../db/index.js';
import { Where, buildSet, containsPattern, orderBy, paginate } from '../utils/sql.js';

const SORT = { due_at: 'a.due_at', created_at: 'a.created_at', title: 'lower(a.title)' };

const COLUMNS = `
  a.id, a.course_id, a.title, a.description, a.due_at, a.max_points, a.allow_late, a.status,
  a.created_by, a.published_at, a.created_at, a.updated_at,
  json_build_object('id', c.id, 'code', c.code, 'title', c.title) AS course,
  (SELECT COUNT(*)::int FROM submissions s WHERE s.assignment_id = a.id) AS submission_count
`;
const FROM = 'assignments a JOIN courses c ON c.id = a.course_id';

export const assignmentsRepo = {
  /** Assignment plus the course fields the access guards need. */
  async findRaw(id, ex = db) {
    const { rows } = await ex.query(
      `SELECT a.*, c.teacher_id, c.is_archived AS course_archived
       FROM assignments a JOIN courses c ON c.id = a.course_id
       WHERE a.id = $1`,
      [id],
    );
    return rows[0] ?? null;
  },

  async findDetailed(id, ex = db) {
    const { rows } = await ex.query(`SELECT ${COLUMNS} FROM ${FROM} WHERE a.id = $1`, [id]);
    return rows[0] ?? null;
  },

  async create({ courseId, title, description = '', dueAt, maxPoints, allowLate, status, createdBy }, ex = db) {
    const { rows } = await ex.query(
      `INSERT INTO assignments (course_id, title, description, due_at, max_points, allow_late, status, created_by, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $7 = 'published' THEN now() END)
       RETURNING id`,
      [courseId, title, description, dueAt, maxPoints, allowLate, status, createdBy],
    );
    return rows[0].id;
  },

  async update(id, fields, ex = db) {
    const set = buildSet(fields);
    if (set.isEmpty) return;
    await ex.query(`UPDATE assignments SET ${set.sql} WHERE id = $${set.nextIndex}`, [...set.params, id]);
  },

  async remove(id, ex = db) {
    await ex.query('DELETE FROM assignments WHERE id = $1', [id]);
  },

  async submissionCount(id, ex = db) {
    const { rows } = await ex.query('SELECT COUNT(*)::int AS n FROM submissions WHERE assignment_id = $1', [id]);
    return rows[0].n;
  },

  async maxGrade(id, ex = db) {
    const { rows } = await ex.query('SELECT MAX(grade) AS max FROM submissions WHERE assignment_id = $1', [id]);
    return rows[0].max ?? null;
  },

  /**
   * Role-scoped listing:
   *  - admin: every assignment
   *  - teacher: assignments of courses they teach (drafts included)
   *  - student: non-draft assignments of courses they are enrolled in
   */
  async list({ user, courseId, status, due, search, sort, order, page, limit, now }) {
    const where = new Where();
    if (user.role === 'teacher') where.add('c.teacher_id = ?', user.id);
    if (user.role === 'student') {
      where
        .add('EXISTS (SELECT 1 FROM enrollments e WHERE e.course_id = a.course_id AND e.student_id = ?)', user.id)
        .add("a.status <> 'draft'");
    }
    if (courseId) where.add('a.course_id = ?', courseId);
    if (status) where.add('a.status = ?', status);
    if (due === 'upcoming') where.add('a.due_at > ?', now);
    if (due === 'past') where.add('a.due_at <= ?', now);
    if (search) where.add(`a.title ILIKE ? ESCAPE '\\'`, containsPattern(search));

    return paginate({
      select: COLUMNS,
      from: FROM,
      where,
      order: orderBy(SORT, sort, order, 'a.id'),
      page,
      limit,
    });
  },

  async stats(assignment, ex = db) {
    const { rows } = await ex.query(
      `SELECT
         (SELECT COUNT(*)::int FROM enrollments WHERE course_id = $2)                               AS enrolled,
         COUNT(s.id)::int                                                                            AS submitted,
         COUNT(s.id) FILTER (WHERE s.status = 'graded')::int                                         AS graded,
         COUNT(s.id) FILTER (WHERE s.status = 'submitted')::int                                      AS pending_grading,
         COUNT(s.id) FILTER (WHERE s.submitted_at > $3)::int                                         AS late,
         ROUND(AVG(s.grade) FILTER (WHERE s.status = 'graded'), 2)                                   AS average_grade,
         MAX(s.grade)                                                                                AS highest_grade,
         MIN(s.grade)                                                                                AS lowest_grade
       FROM submissions s
       WHERE s.assignment_id = $1`,
      [assignment.id, assignment.course_id, assignment.due_at],
    );
    const missing = await ex.query(
      `SELECT u.id, u.name, u.email, u.roll_number
       FROM enrollments e JOIN users u ON u.id = e.student_id
       WHERE e.course_id = $1
         AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.assignment_id = $2 AND s.student_id = e.student_id)
       ORDER BY lower(u.name)`,
      [assignment.course_id, assignment.id],
    );
    return { ...rows[0], missing: missing.rowCount, missing_students: missing.rows };
  },
};
