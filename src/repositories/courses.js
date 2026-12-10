import { db } from '../db/index.js';
import { Where, buildSet, containsPattern, orderBy, paginate } from '../utils/sql.js';

const SORT = { created_at: 'c.created_at', title: 'lower(c.title)', code: 'c.code' };

/** Full course shape. Drafts are only counted for staff (code-controlled literal, never user input). */
const detailedSelect = (includeDrafts) => `
  c.id, c.code, c.title, c.description, c.teacher_id, c.is_archived, c.created_at, c.updated_at,
  json_build_object('id', t.id, 'name', t.name, 'email', t.email) AS teacher,
  (SELECT COUNT(*)::int FROM enrollments e WHERE e.course_id = c.id) AS student_count,
  (SELECT COUNT(*)::int FROM assignments a WHERE a.course_id = c.id ${includeDrafts ? '' : "AND a.status <> 'draft'"}) AS assignment_count
`;
const FROM = 'courses c JOIN users t ON t.id = c.teacher_id';

export const coursesRepo = {
  /** Minimal row used by the access guards. */
  async findRaw(id, ex = db) {
    const { rows } = await ex.query(
      'SELECT id, code, title, teacher_id, is_archived FROM courses WHERE id = $1',
      [id],
    );
    return rows[0] ?? null;
  },

  async findDetailed(id, { includeDrafts = true } = {}, ex = db) {
    const { rows } = await ex.query(`SELECT ${detailedSelect(includeDrafts)} FROM ${FROM} WHERE c.id = $1`, [id]);
    return rows[0] ?? null;
  },

  async create({ code, title, description = '', teacherId }, ex = db) {
    const { rows } = await ex.query(
      'INSERT INTO courses (code, title, description, teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [code, title, description, teacherId],
    );
    return rows[0].id;
  },

  async update(id, fields, ex = db) {
    const set = buildSet(fields);
    if (set.isEmpty) return;
    await ex.query(`UPDATE courses SET ${set.sql} WHERE id = $${set.nextIndex}`, [...set.params, id]);
  },

  async remove(id, ex = db) {
    await ex.query('DELETE FROM courses WHERE id = $1', [id]);
  },

  async assignmentCount(id, ex = db) {
    const { rows } = await ex.query('SELECT COUNT(*)::int AS n FROM assignments WHERE course_id = $1', [id]);
    return rows[0].n;
  },

  /** Role-scoped listing: admin sees all, teacher sees own, student sees enrolled. */
  async list({ user, search, isArchived, teacherId, sort, order, page, limit }) {
    const where = new Where();
    if (user.role === 'teacher') where.add('c.teacher_id = ?', user.id);
    if (user.role === 'student') {
      where.add('EXISTS (SELECT 1 FROM enrollments e WHERE e.course_id = c.id AND e.student_id = ?)', user.id);
    }
    if (user.role === 'admin' && teacherId) where.add('c.teacher_id = ?', teacherId);
    if (isArchived !== undefined) where.add('c.is_archived = ?', isArchived);
    if (search) {
      const p = containsPattern(search);
      where.add(`(c.title ILIKE ? ESCAPE '\\' OR c.code ILIKE ? ESCAPE '\\')`, p, p);
    }

    return paginate({
      select: detailedSelect(user.role !== 'student'),
      from: FROM,
      where,
      order: orderBy(SORT, sort, order, 'c.id'),
      page,
      limit,
    });
  },
};
