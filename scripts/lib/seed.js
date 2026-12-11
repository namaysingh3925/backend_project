import { db } from '../../src/db/index.js';
import { assignmentsRepo } from '../../src/repositories/assignments.js';
import { coursesRepo } from '../../src/repositories/courses.js';
import { enrollmentsRepo } from '../../src/repositories/enrollments.js';
import { submissionsRepo } from '../../src/repositories/submissions.js';
import { usersRepo } from '../../src/repositories/users.js';
import { hashPassword } from '../../src/utils/crypto.js';
import { DEMO_ACCOUNTS } from './demo-accounts.js';

export { DEMO_ACCOUNTS };

/** Create the user if the email is not taken yet. Returns { user, created }. */
export async function ensureUser({ name, email, password, role, roll_number }) {
  const existing = await usersRepo.findByEmailWithHash(email);
  if (existing) {
    const { password_hash: _hidden, ...user } = existing;
    return { user, created: false };
  }
  const user = await usersRepo.create({
    name,
    email,
    passwordHash: await hashPassword(password),
    role,
    rollNumber: roll_number ?? null,
  });
  return { user, created: true };
}

/** A small, realistic dataset: one teacher, three students, a course, assignments and a submission. */
export async function seedDemo({ log = console.log, password } = {}) {
  // `password` replaces the public README demo passwords (used for a live/remote database).
  const account = (a) => (password ? { ...a, password } : a);
  const { user: teacher } = await ensureUser(account(DEMO_ACCOUNTS.teacher));
  const students = [];
  for (const s of DEMO_ACCOUNTS.students) students.push((await ensureUser(account(s))).user);

  const { rows } = await db.query("SELECT id FROM courses WHERE upper(code) = 'CS301'");
  if (rows.length) {
    log('Demo course CS301 already exists — skipping course data.');
    return;
  }

  const courseId = await coursesRepo.create({
    code: 'CS301',
    title: 'Full Stack Web Development',
    description: 'Node.js, Express, React and Postgres — CIA practical course.',
    teacherId: teacher.id,
  });
  await enrollmentsRepo.enrollMany(courseId, students.map((s) => s.id));

  const day = 86_400_000;
  const apiId = await assignmentsRepo.create({
    courseId,
    title: 'Build a REST API with Express',
    description: 'Implement CRUD endpoints with validation, JWT auth and role-based access.',
    dueAt: new Date(Date.now() + 7 * day),
    maxPoints: 100,
    allowLate: true,
    status: 'published',
    createdBy: teacher.id,
  });
  await assignmentsRepo.create({
    courseId,
    title: 'React Frontend Integration',
    description: 'Connect the React app to the API with Axios. Handle loading, errors and auth.',
    dueAt: new Date(Date.now() + 21 * day),
    maxPoints: 100,
    allowLate: false,
    status: 'draft',
    createdBy: teacher.id,
  });
  await submissionsRepo.create({
    assignmentId: apiId,
    studentId: students[0].id,
    contentText: 'My API is in the linked repository. All endpoints are tested with Postman.',
    linkUrl: 'https://github.com/example/assignment-api',
    submittedAt: new Date(),
  });

  log('Demo data created: course CS301 with 3 students, 2 assignments (1 draft) and 1 submission.');
}
