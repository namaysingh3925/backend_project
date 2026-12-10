import { db } from '../db/index.js';
import { Where, buildSet, containsPattern, orderBy, paginate } from '../utils/sql.js';

/** Columns that are safe to return to clients (never password_hash). */
export const USER_COLUMNS =
  'id, name, email, role, roll_number, is_active, last_login_at, created_at, updated_at';

const SORT = {
  created_at: 'created_at',
  name: 'lower(name)',
  email: 'lower(email)',
  role: 'role',
};

export const usersRepo = {
  async findById(id, ex = db) {
    const { rows } = await ex.query(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [id]);
    return rows[0] ?? null;
  },

  async findByEmailWithHash(email, ex = db) {
    const { rows } = await ex.query(
      `SELECT ${USER_COLUMNS}, password_hash FROM users WHERE lower(email) = lower($1)`,
      [email],
    );
    return rows[0] ?? null;
  },

  async findHashById(id, ex = db) {
    const { rows } = await ex.query('SELECT password_hash FROM users WHERE id = $1', [id]);
    return rows[0]?.password_hash ?? null;
  },

  async create({ name, email, passwordHash, role = 'student', rollNumber = null, isActive = true }, ex = db) {
    const { rows } = await ex.query(
      `INSERT INTO users (name, email, password_hash, role, roll_number, is_active)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING ${USER_COLUMNS}`,
      [name, email, passwordHash, role, rollNumber, isActive],
    );
    return rows[0];
  },

  /** `fields` uses column names: name, email, role, roll_number, is_active, password_hash. */
  async update(id, fields, ex = db) {
    const set = buildSet(fields);
    if (set.isEmpty) return usersRepo.findById(id, ex);
    const { rows } = await ex.query(
      `UPDATE users SET ${set.sql} WHERE id = $${set.nextIndex} RETURNING ${USER_COLUMNS}`,
      [...set.params, id],
    );
    return rows[0] ?? null;
  },

  async touchLastLogin(id, ex = db) {
    const { rows } = await ex.query(
      `UPDATE users SET last_login_at = now() WHERE id = $1 RETURNING ${USER_COLUMNS}`,
      [id],
    );
    return rows[0] ?? null;
  },

  async remove(id, ex = db) {
    const { rowCount } = await ex.query('DELETE FROM users WHERE id = $1', [id]);
    return rowCount > 0;
  },

  async list({ search, role, isActive, sort, order, page, limit }) {
    const where = new Where();
    if (search) {
      const pattern = containsPattern(search);
      where.add(
        `(name ILIKE ? ESCAPE '\\' OR email ILIKE ? ESCAPE '\\' OR COALESCE(roll_number, '') ILIKE ? ESCAPE '\\')`,
        pattern,
        pattern,
        pattern,
      );
    }
    if (role) where.add('role = ?', role);
    if (isActive !== undefined) where.add('is_active = ?', isActive);

    return paginate({
      select: USER_COLUMNS,
      from: 'users',
      where,
      order: orderBy(SORT, sort, order, 'id'),
      page,
      limit,
    });
  },

  /** How many records reference this user (blocks deletion / role changes). */
  async dependencyCounts(id, ex = db) {
    const { rows } = await ex.query(
      `SELECT
         (SELECT COUNT(*)::int FROM courses     WHERE teacher_id = $1) AS courses,
         (SELECT COUNT(*)::int FROM enrollments WHERE student_id = $1) AS enrollments,
         (SELECT COUNT(*)::int FROM assignments WHERE created_by = $1) AS assignments,
         (SELECT COUNT(*)::int FROM submissions WHERE student_id = $1) AS submissions`,
      [id],
    );
    return rows[0];
  },

  /** Active students matching any of the given ids or (lower-cased) emails. */
  async findStudentsByIdsOrEmails(ids, emails, ex = db) {
    const { rows } = await ex.query(
      `SELECT ${USER_COLUMNS} FROM users
       WHERE role = 'student' AND is_active
         AND (id = ANY($1::uuid[]) OR lower(email) = ANY($2::text[]))`,
      [ids, emails],
    );
    return rows;
  },

  async findActiveTeacher(id, ex = db) {
    const { rows } = await ex.query(
      `SELECT ${USER_COLUMNS} FROM users WHERE id = $1 AND role = 'teacher' AND is_active`,
      [id],
    );
    return rows[0] ?? null;
  },
};
