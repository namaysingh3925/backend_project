import { db } from '../db/index.js';
import { Where, buildSet, orderBy, paginate } from '../utils/sql.js';

const SORT = { submitted_at: 's.submitted_at', grade: 's.grade', created_at: 's.created_at' };

const JOINS = `
  submissions s
  JOIN assignments a ON a.id = s.assignment_id
  JOIN courses c     ON c.id = a.course_id
  JOIN users u       ON u.id = s.student_id
`;

const LIST_COLUMNS = `
  s.id, s.assignment_id, s.student_id, s.link_url, s.status, s.grade, s.feedback, s.graded_by, s.graded_at,
  s.submitted_at, s.created_at, s.updated_at,
  (s.submitted_at > a.due_at) AS is_late,
  (SELECT COUNT(*)::int FROM submission_files f WHERE f.submission_id = s.id) AS file_count,
  json_build_object('id', a.id, 'title', a.title, 'due_at', a.due_at, 'max_points', a.max_points) AS assignment,
  json_build_object('id', c.id, 'code', c.code, 'title', c.title) AS course,
  json_build_object('id', u.id, 'name', u.name, 'email', u.email, 'roll_number', u.roll_number) AS student
`;

const DETAIL_COLUMNS = `
  s.id, s.assignment_id, s.student_id, s.content_text, s.link_url, s.status, s.grade, s.feedback,
  s.graded_by, s.graded_at, s.submitted_at, s.created_at, s.updated_at,
  (s.submitted_at > a.due_at) AS is_late,
  json_build_object('id', a.id, 'title', a.title, 'due_at', a.due_at, 'max_points', a.max_points,
                    'allow_late', a.allow_late, 'status', a.status) AS assignment,
  json_build_object('id', c.id, 'code', c.code, 'title', c.title) AS course,
  json_build_object('id', u.id, 'name', u.name, 'email', u.email, 'roll_number', u.roll_number) AS student,
  COALESCE((
    SELECT json_agg(json_build_object('id', f.id, 'original_name', f.original_name, 'mime_type', f.mime_type,
                                      'size_bytes', f.size_bytes, 'created_at', f.created_at)
                    ORDER BY f.seq)
    FROM submission_files f WHERE f.submission_id = s.id
  ), '[]'::json) AS files
`;

export const submissionsRepo = {
  /** Submission plus the assignment/course fields needed for access checks and business rules. */
  async findRaw(id, ex = db) {
    const { rows } = await ex.query(
      `SELECT s.*, a.course_id, a.due_at, a.allow_late, a.status AS assignment_status, a.max_points,
              c.teacher_id, c.is_archived AS course_archived
       FROM submissions s
       JOIN assignments a ON a.id = s.assignment_id
       JOIN courses c     ON c.id = a.course_id
       WHERE s.id = $1`,
      [id],
    );
    return rows[0] ?? null;
  },

  async findDetailed(id, ex = db) {
    const { rows } = await ex.query(`SELECT ${DETAIL_COLUMNS} FROM ${JOINS} WHERE s.id = $1`, [id]);
    return rows[0] ?? null;
  },

  async findByAssignmentAndStudent(assignmentId, studentId, ex = db) {
    const { rows } = await ex.query(
      'SELECT id, status FROM submissions WHERE assignment_id = $1 AND student_id = $2',
      [assignmentId, studentId],
    );
    return rows[0] ?? null;
  },

  /** The calling student's own submission summary for one assignment (or null). */
  async summaryFor(assignmentId, studentId, dueAt, ex = db) {
    const { rows } = await ex.query(
      `SELECT id, status, grade, feedback, submitted_at, graded_at, (submitted_at > $3) AS is_late
       FROM submissions WHERE assignment_id = $1 AND student_id = $2`,
      [assignmentId, studentId, dueAt],
    );
    return rows[0] ?? null;
  },

  /** Map of assignment_id -> the student's submission summary, for a page of assignments. */
  async summariesFor(assignmentIds, studentId, ex = db) {
    if (!assignmentIds.length) return new Map();
    const { rows } = await ex.query(
      `SELECT id, assignment_id, status, grade, submitted_at, graded_at
       FROM submissions WHERE student_id = $1 AND assignment_id = ANY($2::uuid[])`,
      [studentId, assignmentIds],
    );
    return new Map(rows.map(({ assignment_id, ...rest }) => [assignment_id, rest]));
  },

  async create({ assignmentId, studentId, contentText, linkUrl, submittedAt }, ex = db) {
    const { rows } = await ex.query(
      `INSERT INTO submissions (assignment_id, student_id, content_text, link_url, submitted_at)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [assignmentId, studentId, contentText, linkUrl, submittedAt],
    );
    return rows[0].id;
  },

  async updateContent(id, fields, ex = db) {
    const set = buildSet(fields);
    if (set.isEmpty) return;
    await ex.query(`UPDATE submissions SET ${set.sql} WHERE id = $${set.nextIndex}`, [...set.params, id]);
  },

  async touchSubmittedAt(id, submittedAt, ex = db) {
    await ex.query('UPDATE submissions SET submitted_at = $2 WHERE id = $1', [id, submittedAt]);
  },

  async grade(id, { grade, feedback, gradedBy, gradedAt }, ex = db) {
    const set = buildSet({ status: 'graded', grade, feedback, graded_by: gradedBy, graded_at: gradedAt });
    await ex.query(`UPDATE submissions SET ${set.sql} WHERE id = $${set.nextIndex}`, [...set.params, id]);
  },

  async remove(id, ex = db) {
    await ex.query('DELETE FROM submissions WHERE id = $1', [id]);
  },

  // ---- files ----------------------------------------------------------------
  async addFiles(submissionId, files, ex = db) {
    for (const f of files) {
      await ex.query(
        `INSERT INTO submission_files (submission_id, storage_path, original_name, mime_type, size_bytes)
         VALUES ($1, $2, $3, $4, $5)`,
        [submissionId, f.storage_path, f.original_name, f.mime_type, f.size_bytes],
      );
    }
  },

  async fileCount(submissionId, ex = db) {
    const { rows } = await ex.query(
      'SELECT COUNT(*)::int AS n FROM submission_files WHERE submission_id = $1',
      [submissionId],
    );
    return rows[0].n;
  },

  async findFile(submissionId, fileId, ex = db) {
    const { rows } = await ex.query(
      'SELECT * FROM submission_files WHERE id = $1 AND submission_id = $2',
      [fileId, submissionId],
    );
    return rows[0] ?? null;
  },

  async deleteFile(fileId, ex = db) {
    await ex.query('DELETE FROM submission_files WHERE id = $1', [fileId]);
  },

  async listFilePaths(submissionId, ex = db) {
    const { rows } = await ex.query(
      'SELECT storage_path FROM submission_files WHERE submission_id = $1',
      [submissionId],
    );
    return rows.map((r) => r.storage_path);
  },

  /** Role-scoped listing: students see their own, teachers see their courses', admins see all. */
  async list({ user, assignmentId, courseId, studentId, status, isLate, sort, order, page, limit }) {
    const where = new Where();
    if (user.role === 'student') where.add('s.student_id = ?', user.id);
    if (user.role === 'teacher') where.add('c.teacher_id = ?', user.id);
    if (user.role !== 'student' && studentId) where.add('s.student_id = ?', studentId);
    if (assignmentId) where.add('s.assignment_id = ?', assignmentId);
    if (courseId) where.add('a.course_id = ?', courseId);
    if (status) where.add('s.status = ?', status);
    if (isLate === true) where.add('s.submitted_at > a.due_at');
    if (isLate === false) where.add('s.submitted_at <= a.due_at');

    return paginate({
      select: LIST_COLUMNS,
      from: JOINS,
      where,
      order: `${orderBy(SORT, sort, order)} NULLS LAST, s.id ASC`,
      page,
      limit,
    });
  },
};
