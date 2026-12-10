import { after, before, beforeEach, describe, it } from 'node:test';
import { expect } from 'expect';
import { setupTestApp } from './helpers/app.js';
import {
  bearer,
  enroll,
  expectError,
  expectOk,
  expectValidation,
  inDays,
  makeAssignment,
  makeCourse,
  makeSubmission,
  makeUser,
  randomId,
} from './helpers/factories.js';

let ctx;
let admin;
let teacherA;
let teacherB;
let s1;
let s2;
let outsider;
let course;

before(async () => {
  ctx = await setupTestApp();
});
after(() => ctx.teardown());
beforeEach(async () => {
  await ctx.reset();
  admin = await makeUser({ role: 'admin' });
  teacherA = await makeUser({ role: 'teacher' });
  teacherB = await makeUser({ role: 'teacher' });
  s1 = await makeUser({ role: 'student', name: 'Anika S' });
  s2 = await makeUser({ role: 'student', name: 'Bilal S' });
  outsider = await makeUser({ role: 'student', name: 'Zed Outsider' });
  course = await makeCourse(teacherA, { code: 'WEB', title: 'Web Development' });
  await enroll(course, s1, s2);
});

const validAssignment = (over = {}) => ({
  title: 'Build a REST API',
  description: 'Use Express and Postgres',
  due_at: inDays(7).toISOString(),
  ...over,
});

describe('POST /api/v1/courses/:id/assignments', () => {
  it('the course teacher creates a draft with sensible defaults', async () => {
    const res = await ctx.api.post(`/api/v1/courses/${course.id}/assignments`).set(bearer(teacherA)).send(validAssignment());
    const body = expectOk(res, 201);
    expect(body.data).toMatchObject({
      course_id: course.id,
      title: 'Build a REST API',
      status: 'draft',
      max_points: 100,
      allow_late: false,
      published_at: null,
      created_by: teacherA.id,
      submission_count: 0,
      is_past_due: false,
      course: { id: course.id, code: 'WEB', title: 'Web Development' },
    });
  });

  it('can publish immediately (published_at is set) with custom points and late policy', async () => {
    const res = await ctx.api
      .post(`/api/v1/courses/${course.id}/assignments`)
      .set(bearer(teacherA))
      .send(validAssignment({ status: 'published', max_points: 50.5, allow_late: true }));
    expect(expectOk(res, 201).data).toMatchObject({ status: 'published', max_points: 50.5, allow_late: true });
    expect(res.body.data.published_at).toBeTruthy();
  });

  it('an admin can create assignments in any course', async () => {
    expect((await ctx.api.post(`/api/v1/courses/${course.id}/assignments`).set(bearer(admin)).send(validAssignment())).status).toBe(201);
  });

  it('another teacher gets 403, students get 403', async () => {
    expectError(await ctx.api.post(`/api/v1/courses/${course.id}/assignments`).set(bearer(teacherB)).send(validAssignment()), 403, 'NOT_COURSE_TEACHER');
    expectError(await ctx.api.post(`/api/v1/courses/${course.id}/assignments`).set(bearer(s1)).send(validAssignment()), 403, 'INSUFFICIENT_ROLE');
  });

  it('409 COURSE_ARCHIVED for an archived course', async () => {
    const archived = await makeCourse(teacherA, { is_archived: true });
    expectError(await ctx.api.post(`/api/v1/courses/${archived.id}/assignments`).set(bearer(teacherA)).send(validAssignment()), 409, 'COURSE_ARCHIVED');
  });

  it('rejects a due date in the past', async () => {
    const res = await ctx.api.post(`/api/v1/courses/${course.id}/assignments`).set(bearer(teacherA)).send(validAssignment({ due_at: inDays(-1).toISOString() }));
    expectValidation(res, 'body.due_at');
  });

  it('validates every field', async () => {
    const res = await ctx.api
      .post(`/api/v1/courses/${course.id}/assignments`)
      .set(bearer(teacherA))
      .send({ title: 'ab', due_at: 'next friday', max_points: 0, allow_late: 'yes', status: 'closed', grade: 1 });
    expectValidation(res, 'body.title', 'body.due_at', 'body.max_points', 'body.allow_late', 'body.status', 'body.grade');
    expectValidation(
      await ctx.api.post(`/api/v1/courses/${course.id}/assignments`).set(bearer(teacherA)).send(validAssignment({ max_points: 10.123 })),
      'body.max_points',
    );
    expectValidation(
      await ctx.api.post(`/api/v1/courses/${course.id}/assignments`).set(bearer(teacherA)).send(validAssignment({ max_points: 1001 })),
      'body.max_points',
    );
  });

  it('404 COURSE_NOT_FOUND for an unknown course', async () => {
    expectError(await ctx.api.post(`/api/v1/courses/${randomId()}/assignments`).set(bearer(admin)).send(validAssignment()), 404, 'COURSE_NOT_FOUND');
  });
});

describe('GET /api/v1/assignments', () => {
  let draft;
  let published;
  let past;
  let otherCourseAssignment;
  beforeEach(async () => {
    draft = await makeAssignment(course, { title: 'Draft Work', status: 'draft', due_at: inDays(10) });
    published = await makeAssignment(course, { title: 'Published Work', due_at: inDays(3) });
    past = await makeAssignment(course, { title: 'Old Closed Work', status: 'closed', due_at: inDays(-3) });
    const other = await makeCourse(teacherB, { code: 'OTH' });
    otherCourseAssignment = await makeAssignment(other, { title: 'Other Course Work' });
  });

  it('a teacher sees all assignments (drafts included) of their own courses only', async () => {
    const res = await ctx.api.get('/api/v1/assignments').set(bearer(teacherA));
    const ids = expectOk(res).data.map((a) => a.id);
    expect(ids.sort()).toEqual([draft.id, published.id, past.id].sort());
    expect(res.body.data[0].submission_count).toBe(0);
  });

  it('a student sees only non-draft assignments of enrolled courses, plus their own submission', async () => {
    await makeSubmission(published, s1);
    const res = await ctx.api.get('/api/v1/assignments').set(bearer(s1));
    const body = expectOk(res);
    expect(body.data.map((a) => a.id)).toEqual([past.id, published.id]); // sorted by due date ascending
    const pub = body.data.find((a) => a.id === published.id);
    expect(pub.my_submission).toMatchObject({ status: 'submitted', is_late: false });
    expect(pub.submission_count).toBeUndefined();
    expect(body.data.find((a) => a.id === past.id).my_submission).toBeNull();

    expect((await ctx.api.get('/api/v1/assignments').set(bearer(outsider))).body.data).toEqual([]);
  });

  it('an admin sees every assignment', async () => {
    const res = await ctx.api.get('/api/v1/assignments').set(bearer(admin));
    expect(res.body.meta.pagination.total).toBe(4);
    expect(res.body.data.map((a) => a.id)).toContain(otherCourseAssignment.id);
  });

  it('filters by course, status, due window and search; paginates', async () => {
    const get = (qs) => ctx.api.get(`/api/v1/assignments?${qs}`).set(bearer(admin));
    expect((await get(`course_id=${course.id}`)).body.meta.pagination.total).toBe(3);
    expect((await get('status=draft')).body.data.map((a) => a.id)).toEqual([draft.id]);
    expect((await get('due=past')).body.data.map((a) => a.id)).toEqual([past.id]);
    expect((await get('due=upcoming')).body.meta.pagination.total).toBe(3);
    expect((await get('search=published')).body.data.map((a) => a.id)).toEqual([published.id]);
    const page = await get('limit=1&page=2&sort=title&order=asc');
    expect(page.body.data.map((a) => a.title)).toEqual(['Old Closed Work']);
    expect(page.body.data[0].is_past_due).toBe(true);
  });

  it('rejects invalid filters and requires a token', async () => {
    expectValidation(await ctx.api.get('/api/v1/assignments?status=archived').set(bearer(admin)), 'query.status');
    expectValidation(await ctx.api.get('/api/v1/assignments?due=tomorrow').set(bearer(admin)), 'query.due');
    expectError(await ctx.api.get('/api/v1/assignments'), 401, 'UNAUTHENTICATED');
  });
});

describe('GET /api/v1/assignments/:id', () => {
  it('the teacher sees a draft with its submission count', async () => {
    const draft = await makeAssignment(course, { status: 'draft' });
    const res = await ctx.api.get(`/api/v1/assignments/${draft.id}`).set(bearer(teacherA));
    expect(expectOk(res).data).toMatchObject({ id: draft.id, status: 'draft', submission_count: 0 });
  });

  it('an enrolled student sees a published assignment with their submission summary', async () => {
    const a = await makeAssignment(course);
    await makeSubmission(a, s1, { status: 'graded', grade: 88, feedback: 'Nice' });
    const res = await ctx.api.get(`/api/v1/assignments/${a.id}`).set(bearer(s1));
    const body = expectOk(res);
    expect(body.data.my_submission).toMatchObject({ status: 'graded', grade: 88, feedback: 'Nice', is_late: false });
    expect(body.data.submission_count).toBeUndefined();
    expect((await ctx.api.get(`/api/v1/assignments/${a.id}`).set(bearer(s2))).body.data.my_submission).toBeNull();
  });

  it('students cannot see drafts (404) or assignments of courses they are not in (403)', async () => {
    const draft = await makeAssignment(course, { status: 'draft' });
    expectError(await ctx.api.get(`/api/v1/assignments/${draft.id}`).set(bearer(s1)), 404, 'ASSIGNMENT_NOT_FOUND');
    const a = await makeAssignment(course);
    expectError(await ctx.api.get(`/api/v1/assignments/${a.id}`).set(bearer(outsider)), 403, 'NOT_ENROLLED');
  });

  it('another teacher gets 403; unknown ids 404; malformed ids 400', async () => {
    const a = await makeAssignment(course);
    expectError(await ctx.api.get(`/api/v1/assignments/${a.id}`).set(bearer(teacherB)), 403, 'NOT_COURSE_TEACHER');
    expectError(await ctx.api.get(`/api/v1/assignments/${randomId()}`).set(bearer(admin)), 404, 'ASSIGNMENT_NOT_FOUND');
    expectValidation(await ctx.api.get('/api/v1/assignments/123').set(bearer(admin)), 'params.id');
  });
});

describe('PATCH /api/v1/assignments/:id', () => {
  it('updates fields and moves through the lifecycle draft -> published -> closed -> published', async () => {
    const a = await makeAssignment(course, { status: 'draft' });
    const patch = (body) => ctx.api.patch(`/api/v1/assignments/${a.id}`).set(bearer(teacherA)).send(body);

    const edited = await patch({ title: 'Renamed Assignment', allow_late: true, max_points: 20, due_at: inDays(14).toISOString() });
    expect(expectOk(edited).data).toMatchObject({ title: 'Renamed Assignment', allow_late: true, max_points: 20 });

    const published = await patch({ status: 'published' });
    expect(expectOk(published).data.status).toBe('published');
    expect(published.body.data.published_at).toBeTruthy();

    expect(expectOk(await patch({ status: 'closed' })).data.status).toBe('closed');
    expect(expectOk(await patch({ status: 'published' })).data.status).toBe('published');
  });

  it('rejects invalid status transitions', async () => {
    const draft = await makeAssignment(course, { status: 'draft' });
    expectError(await ctx.api.patch(`/api/v1/assignments/${draft.id}`).set(bearer(teacherA)).send({ status: 'closed' }), 409, 'INVALID_STATUS_TRANSITION');

    const withWork = await makeAssignment(course);
    await makeSubmission(withWork, s1);
    expectError(await ctx.api.patch(`/api/v1/assignments/${withWork.id}`).set(bearer(teacherA)).send({ status: 'draft' }), 409, 'INVALID_STATUS_TRANSITION');
  });

  it('a published assignment without submissions can go back to draft', async () => {
    const a = await makeAssignment(course);
    expect(expectOk(await ctx.api.patch(`/api/v1/assignments/${a.id}`).set(bearer(teacherA)).send({ status: 'draft' })).data.status).toBe('draft');
  });

  it('refuses to lower max_points below an existing grade', async () => {
    const a = await makeAssignment(course, { max_points: 100 });
    await makeSubmission(a, s1, { status: 'graded', grade: 80 });
    expectError(await ctx.api.patch(`/api/v1/assignments/${a.id}`).set(bearer(teacherA)).send({ max_points: 50 }), 409, 'GRADE_EXCEEDS_MAX_POINTS');
    expect((await ctx.api.patch(`/api/v1/assignments/${a.id}`).set(bearer(teacherA)).send({ max_points: 80 })).status).toBe(200);
  });

  it('rejects a past due date, empty bodies and unknown fields', async () => {
    const a = await makeAssignment(course);
    expectValidation(await ctx.api.patch(`/api/v1/assignments/${a.id}`).set(bearer(teacherA)).send({ due_at: inDays(-2).toISOString() }), 'body.due_at');
    expectValidation(await ctx.api.patch(`/api/v1/assignments/${a.id}`).set(bearer(teacherA)).send({}));
    expectValidation(await ctx.api.patch(`/api/v1/assignments/${a.id}`).set(bearer(teacherA)).send({ course_id: randomId() }), 'body.course_id');
  });

  it('other teachers and students are refused; admin is allowed', async () => {
    const a = await makeAssignment(course);
    expectError(await ctx.api.patch(`/api/v1/assignments/${a.id}`).set(bearer(teacherB)).send({ title: 'Hijacked Title' }), 403, 'NOT_COURSE_TEACHER');
    expectError(await ctx.api.patch(`/api/v1/assignments/${a.id}`).set(bearer(s1)).send({ title: 'Hijacked Title' }), 403, 'INSUFFICIENT_ROLE');
    expect((await ctx.api.patch(`/api/v1/assignments/${a.id}`).set(bearer(admin)).send({ title: 'Admin Edited' })).status).toBe(200);
  });
});

describe('DELETE /api/v1/assignments/:id', () => {
  it('deletes an assignment that has no submissions', async () => {
    const a = await makeAssignment(course);
    expect((await ctx.api.delete(`/api/v1/assignments/${a.id}`).set(bearer(teacherA))).status).toBe(204);
    expectError(await ctx.api.get(`/api/v1/assignments/${a.id}`).set(bearer(teacherA)), 404, 'ASSIGNMENT_NOT_FOUND');
  });

  it('409 HAS_DEPENDENCIES once students have submitted', async () => {
    const a = await makeAssignment(course);
    await makeSubmission(a, s1);
    const error = expectError(await ctx.api.delete(`/api/v1/assignments/${a.id}`).set(bearer(admin)), 409, 'HAS_DEPENDENCIES');
    expect(error.details.dependencies.submissions).toBe(1);
  });

  it('other teachers and students are refused; unknown ids 404', async () => {
    const a = await makeAssignment(course);
    expectError(await ctx.api.delete(`/api/v1/assignments/${a.id}`).set(bearer(teacherB)), 403, 'NOT_COURSE_TEACHER');
    expectError(await ctx.api.delete(`/api/v1/assignments/${a.id}`).set(bearer(s1)), 403, 'INSUFFICIENT_ROLE');
    expectError(await ctx.api.delete(`/api/v1/assignments/${randomId()}`).set(bearer(admin)), 404, 'ASSIGNMENT_NOT_FOUND');
  });
});

describe('GET /api/v1/assignments/:id/stats', () => {
  it('reports submission, grading, lateness and missing-student numbers', async () => {
    const s3 = await makeUser({ role: 'student', name: 'Chen S' });
    await enroll(course, s3);
    const a = await makeAssignment(course, { due_at: inDays(1), max_points: 100 });
    await makeSubmission(a, s1, { status: 'graded', grade: 90 });
    await makeSubmission(a, s2, { submitted_at: inDays(2) }); // after the deadline -> late

    const res = await ctx.api.get(`/api/v1/assignments/${a.id}/stats`).set(bearer(teacherA));
    expect(expectOk(res).data).toMatchObject({
      enrolled: 3,
      submitted: 2,
      graded: 1,
      pending_grading: 1,
      late: 1,
      average_grade: 90,
      highest_grade: 90,
      lowest_grade: 90,
      missing: 1,
    });
    expect(res.body.data.missing_students.map((s) => s.id)).toEqual([s3.id]);
  });

  it('works with no submissions at all', async () => {
    const a = await makeAssignment(course);
    const res = await ctx.api.get(`/api/v1/assignments/${a.id}/stats`).set(bearer(admin));
    expect(expectOk(res).data).toMatchObject({ enrolled: 2, submitted: 0, graded: 0, average_grade: null, missing: 2 });
  });

  it('students and other teachers are refused', async () => {
    const a = await makeAssignment(course);
    expectError(await ctx.api.get(`/api/v1/assignments/${a.id}/stats`).set(bearer(s1)), 403, 'INSUFFICIENT_ROLE');
    expectError(await ctx.api.get(`/api/v1/assignments/${a.id}/stats`).set(bearer(teacherB)), 403, 'NOT_COURSE_TEACHER');
  });
});
