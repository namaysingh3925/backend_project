import { db } from '../db/index.js';

/** Escape % _ \ so user input is matched literally inside ILIKE ... ESCAPE '\'. */
export const escapeLike = (term) => term.replace(/[\\%_]/g, '\\$&');
export const containsPattern = (term) => `%${escapeLike(term)}%`;

/**
 * Tiny WHERE builder. Use `?` as the placeholder; values are always bound as parameters:
 *   const where = new Where().add('u.role = ?', 'teacher').add('u.name ILIKE ? ESCAPE \'\\\'', pattern);
 */
export class Where {
  constructor() {
    this.clauses = [];
    this.params = [];
  }

  add(clause, ...values) {
    let i = 0;
    const text = clause.replace(/\?/g, () => {
      this.params.push(values[i++]);
      return `$${this.params.length}`;
    });
    this.clauses.push(text);
    return this;
  }

  get sql() {
    return this.clauses.length ? `WHERE ${this.clauses.join(' AND ')}` : '';
  }
}

/**
 * Build a safe ORDER BY from a whitelist: sortMap = { name: 'u.name', created_at: 'u.created_at' }.
 * A stable tie-breaker is appended so pagination never skips or repeats rows.
 */
export function orderBy(sortMap, sort, order, tieBreaker) {
  const column = sortMap[sort] ?? Object.values(sortMap)[0];
  const direction = String(order).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  return `${column} ${direction}${tieBreaker ? `, ${tieBreaker} ASC` : ''}`;
}

/** Run a paginated list query and return { rows, total }. */
export async function paginate({ select, from, where = new Where(), order, page, limit }) {
  const offset = (page - 1) * limit;
  const n = where.params.length;
  const [count, data] = await Promise.all([
    db.query(`SELECT COUNT(*)::int AS n FROM ${from} ${where.sql}`, where.params),
    db.query(
      `SELECT ${select} FROM ${from} ${where.sql} ORDER BY ${order} LIMIT $${n + 1} OFFSET $${n + 2}`,
      [...where.params, limit, offset],
    ),
  ]);
  return { rows: data.rows, total: count.rows[0].n };
}

/** Build "col = $1, col2 = $2" for UPDATE from an object (undefined values are skipped). */
export function buildSet(values) {
  const cols = Object.keys(values).filter((k) => values[k] !== undefined);
  return {
    isEmpty: cols.length === 0,
    sql: cols.map((c, i) => `${c} = $${i + 1}`).join(', '),
    params: cols.map((c) => values[c]),
    nextIndex: cols.length + 1,
  };
}
