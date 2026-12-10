import { after, before, beforeEach, describe, it } from 'node:test';
import { expect } from 'expect';
import { setupTestApp } from './helpers/app.js';
import {
  bearer,
  enroll,
  expectError,
  expectOk,
  inDays,
  makeAssignment,
  makeCourse,
  makeSubmission,
  makeUser,
  randomId,
} from './helpers/factories.js';

let ctx;
let admin;
let teacher;
let otherTeacher;
let s1;
let s2;
let outsider;
let course;
let a1;
let a2;
let draft;

before(async () => {
  ctx = await setupTestApp();
});
after(() => ctx.teardown());
beforeEach(async () => {
  await ctx.reset();
  admin = await makeUser({ role: 'admin' });
  teacher = await makeUser({ role: 'teacher' });
  otherTeacher = await makeUser({ role: 'teacher' });
  s1 = await makeUser({ role: 'student', name: 'Student One' });
  s2 = await makeUser({ role: 'student', name: 'Student Two' });
  outsider = await makeUser({ role: 'student', name: 'Outsider' });

  course = await makeCourse(teacher, { code: 'AI', title: 'Artificial Intelligence' });
  await enroll(course, s1, s2);
  a1 = await makeAssignment(course, { title: 'Search Algorithms', max_points: 50, due_at: inDays(3) });
  a2 = await makeAssignment(course, { title: 'Logic Quiz', max_points: 100, status: 'closed', due_at: inDays(-2) });
  draft = await makeAssignment(course, { title: 'Unreleased', status: 'draft' });

  await makeSubmission(a1, s1, { status: 'graded', grade: 40 });
  await makeSubmission(a2, s1, { status: 'graded', grade: 90, submitted_at: inDays(-3) });
  await makeSubmission(a1, s2); // submitted, not graded; s2 never submitted a2
});

describe('GET /api/v1/courses/:id/gradebook', () => {
  it('gives staff the full matrix with per-student totals (drafts excluded)', async () => {
    const res = await ctx.api.get(`/api/v1/courses/${course.id}/gradebook`).set(bearer(teacher));
    const { data } = expectOk(res);

    expect(data.course).toMatchObject({ id: course.id, code: 'AI', teacher: { id: teacher.id } });
    expect(data.assignments.map((a) => a.id)).toEqual([a2.id, a1.id]); // by due date
    expect(data.assignments.map((a) => a.id)).not.toContain(draft.id);
    expect(data.students.map((r) => r.student.id)).toEqual([s1.id, s2.id]);

    const [row1, row2] = data.students;
    expect(row1.grades[a1.id]).toMatchObject({ status: 'graded', grade: 40, is_late: false });
    expect(row1.summary).toEqual({ submitted: 2, graded: 2, not_submitted: 0, points_earned: 130, points_possible: 150, percentage: 86.67 });
    expect(row2.grades[a2.id]).toBeNull();
    expect(row2.grades[a1.id]).toMatchObject({ status: 'submitted', grade: null });
    expect(row2.summary).toEqual({ submitted: 1, graded: 0, not_submitted: 1, points_earned: 0, points_possible: 0, percentage: null });
  });

  it('a student only gets their own row', async () => {
    const res = await ctx.api.get(`/api/v1/courses/${course.id}/gradebook`).set(bearer(s2));
    const { data } = expectOk(res);
    expect(data.students).toHaveLength(1);
    expect(data.students[0].student.id).toBe(s2.id);
  });

  it('admin can view any gradebook', async () => {
    expect(expectOk(await ctx.api.get(`/api/v1/courses/${course.id}/gradebook`).set(bearer(admin))).data.students).toHaveLength(2);
  });

  it('non-enrolled students and other teachers are refused; unknown courses 404', async () => {
    expectError(await ctx.api.get(`/api/v1/courses/${course.id}/gradebook`).set(bearer(outsider)), 403, 'NOT_ENROLLED');
    expectError(await ctx.api.get(`/api/v1/courses/${course.id}/gradebook`).set(bearer(otherTeacher)), 403, 'NOT_COURSE_TEACHER');
    expectError(await ctx.api.get(`/api/v1/courses/${randomId()}/gradebook`).set(bearer(admin)), 404, 'COURSE_NOT_FOUND');
    expectError(await ctx.api.get(`/api/v1/courses/${course.id}/gradebook`), 401, 'UNAUTHENTICATED');
  });
});

describe('GET /api/v1/dashboard', () => {
  it('admin: system-wide counts', async () => {
    const { data } = expectOk(await ctx.api.get('/api/v1/dashboard').set(bearer(admin)));
    expect(data).toEqual({
      role: 'admin',
      users: { total: 6, admins: 1, teachers: 2, students: 3, inactive: 0 },
      courses: { total: 1, archived: 0 },
      assignments: { total: 3, draft: 1, published: 1, closed: 1 },
      submissions: { total: 3, graded: 2, pending_grading: 1 },
    });
  });

  it('teacher: their courses, upcoming deadlines and the grading queue', async () => {
    const { data } = expectOk(await ctx.api.get('/api/v1/dashboard').set(bearer(teacher)));
    expect(data).toMatchObject({
      role: 'teacher',
      courses: { total: 1, active: 1 },
      students: 2,
      assignments: { total: 3, published: 1 },
      pending_grading: 1,
    });
    expect(data.upcoming_deadlines.map((a) => a.id)).toEqual([a1.id]);
    expect(data.upcoming_deadlines[0].submission_count).toBe(2);
    expect(data.to_grade).toHaveLength(1);
    expect(data.to_grade[0].student.id).toBe(s2.id);

    const other = expectOk(await ctx.api.get('/api/v1/dashboard').set(bearer(otherTeacher))).data;
    expect(other).toMatchObject({ courses: { total: 0, active: 0 }, students: 0, pending_grading: 0, upcoming_deadlines: [], to_grade: [] });
  });

  it('student: own progress, average and recent grades', async () => {
    const one = expectOk(await ctx.api.get('/api/v1/dashboard').set(bearer(s1))).data;
    expect(one).toMatchObject({
      role: 'student',
      courses: 1,
      assignments: { total: 2, submitted: 2, graded: 2, pending: 0, overdue: 0 },
      average_percentage: 85,
      upcoming: [],
    });
    expect(one.recent_grades).toHaveLength(2);

    const two = expectOk(await ctx.api.get('/api/v1/dashboard').set(bearer(s2))).data;
    expect(two).toMatchObject({ assignments: { total: 2, submitted: 1, graded: 0, pending: 0, overdue: 1 }, average_percentage: null });

    const none = expectOk(await ctx.api.get('/api/v1/dashboard').set(bearer(outsider))).data;
    expect(none).toMatchObject({ courses: 0, assignments: { total: 0, submitted: 0, graded: 0, pending: 0, overdue: 0 }, upcoming: [], recent_grades: [] });
  });

  it('lists an upcoming assignment the student has not submitted yet', async () => {
    const next = await makeAssignment(course, { title: 'Neural Nets', due_at: inDays(5) });
    const { data } = expectOk(await ctx.api.get('/api/v1/dashboard').set(bearer(s1)));
    expect(data.upcoming.map((a) => a.id)).toEqual([next.id]);
    expect(data.assignments.pending).toBe(1);
  });

  it('401 without a token', async () => {
    expectError(await ctx.api.get('/api/v1/dashboard'), 401, 'UNAUTHENTICATED');
  });
});
