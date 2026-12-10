import { randomUUID } from 'node:crypto';
import { expect } from 'expect';
import { db } from '../../src/db/index.js';
import { usersRepo } from '../../src/repositories/users.js';
import { hashPassword } from '../../src/utils/crypto.js';
import { signAccessToken } from '../../src/utils/jwt.js';

export const PASSWORD = 'Passw0rd!x';
export const randomId = () => randomUUID();

let counter = 0;

/** Insert a user straight into the database and return it with a ready-to-use access token. */
export async function makeUser({ role = 'student', name, email, password = PASSWORD, is_active = true, roll_number } = {}) {
  counter += 1;
  const user = await usersRepo.create({
    name: name ?? `${role[0].toUpperCase()}${role.slice(1)} User ${counter}`,
    email: email ?? `${role}${counter}.${Date.now()}@test.dev`,
    passwordHash: await hashPassword(password),
    role,
    rollNumber: roll_number ?? null,
    isActive: is_active,
  });
  return { ...user, password, token: signAccessToken(user) };
}

export const bearer = (user) => ({ Authorization: `Bearer ${user.token}` });

const DAY = 86_400_000;
export const inDays = (n) => new Date(Date.now() + n * DAY);

/** Insert a course taught by `teacher`. */
export async function makeCourse(teacher, { code, title, description = '', is_archived = false } = {}) {
  counter += 1;
  const { rows } = await db.query(
    `INSERT INTO courses (code, title, description, teacher_id, is_archived)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [code ?? `CRS${counter}`, title ?? `Course number ${counter}`, description, teacher.id, is_archived],
  );
  return rows[0];
}

export async function enroll(course, ...students) {
  for (const s of students) {
    await db.query('INSERT INTO enrollments (course_id, student_id) VALUES ($1, $2)', [course.id, s.id]);
  }
}

/** Insert an assignment directly (bypasses API rules, so past due dates are allowed). */
export async function makeAssignment(
  course,
  { title, due_at = inDays(7), max_points = 100, allow_late = false, status = 'published', description = '' } = {},
) {
  counter += 1;
  const { rows } = await db.query(
    `INSERT INTO assignments (course_id, title, description, due_at, max_points, allow_late, status, created_by, published_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $7 = 'draft' THEN NULL ELSE now() END)
     RETURNING *`,
    [course.id, title ?? `Assignment ${counter}`, description, due_at, max_points, allow_late, status, course.teacher_id],
  );
  return rows[0];
}

/** Insert a submission directly. */
export async function makeSubmission(
  assignment,
  student,
  { content_text = 'My answer', link_url = null, status = 'submitted', grade = null, feedback = null, submitted_at = new Date() } = {},
) {
  const { rows } = await db.query(
    `INSERT INTO submissions (assignment_id, student_id, content_text, link_url, status, grade, feedback, submitted_at, graded_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $5 = 'graded' THEN now() END)
     RETURNING *`,
    [assignment.id, student.id, content_text, link_url, status, grade, feedback, submitted_at],
  );
  return rows[0];
}

/** Fail with the response body in the message, so a wrong status is easy to debug. */
export function expectStatus(res, status) {
  if (res.status !== status) {
    throw new Error(`Expected HTTP ${status} but got ${res.status}: ${JSON.stringify(res.body)}`);
  }
}

/** Assert the uniform error envelope. */
export function expectError(res, status, code) {
  expectStatus(res, status);
  expect(res.body.success).toBe(false);
  expect(res.body.error.code).toBe(code);
  expect(typeof res.body.error.message).toBe('string');
  expect(typeof res.body.error.requestId).toBe('string');
  return res.body.error;
}

/** Assert a validation error mentions the given field paths. */
export function expectValidation(res, ...paths) {
  const error = expectError(res, 400, 'VALIDATION_ERROR');
  const got = error.details.map((d) => d.path);
  for (const p of paths) {
    if (!got.includes(p)) throw new Error(`Expected a validation detail for "${p}", got: ${JSON.stringify(error.details)}`);
  }
  return error;
}

export function expectOk(res, status = 200) {
  expectStatus(res, status);
  expect(res.body.success).toBe(true);
  return res.body;
}
