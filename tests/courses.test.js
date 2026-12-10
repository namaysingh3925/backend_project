import { after, before, beforeEach, describe, it } from 'node:test';
import { expect } from 'expect';
import { setupTestApp } from './helpers/app.js';
import {
  bearer,
  enroll,
  expectError,
  expectOk,
  expectValidation,
  makeAssignment,
  makeCourse,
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

before(async () => {
  ctx = await setupTestApp();
});
after(() => ctx.teardown());
beforeEach(async () => {
  await ctx.reset();
  admin = await makeUser({ role: 'admin' });
  teacherA = await makeUser({ role: 'teacher', name: 'Teacher Alpha' });
  teacherB = await makeUser({ role: 'teacher', name: 'Teacher Beta' });
  s1 = await makeUser({ role: 'student', name: 'Student One', roll_number: 'R1' });
  s2 = await makeUser({ role: 'student', name: 'Student Two', roll_number: 'R2' });
  outsider = await makeUser({ role: 'student', name: 'Outside Student' });
});

describe('POST /api/v1/courses', () => {
  it('a teacher creates a course they teach (code is upper-cased)', async () => {
    const res = await ctx.api.post('/api/v1/courses').set(bearer(teacherA)).send({ code: 'cs-101', title: 'Intro to Computing', description: 'Basics' });
    const body = expectOk(res, 201);
    expect(body.data).toMatchObject({
      code: 'CS-101',
      title: 'Intro to Computing',
      description: 'Basics',
      teacher_id: teacherA.id,
      is_archived: false,
      student_count: 0,
      assignment_count: 0,
      teacher: { id: teacherA.id, name: 'Teacher Alpha', email: teacherA.email },
    });
  });

  it('a teacher cannot create a course for another teacher', async () => {
    const res = await ctx.api.post('/api/v1/courses').set(bearer(teacherA)).send({ code: 'CS1', title: 'Some Course', teacher_id: teacherB.id });
    expectError(res, 403, 'FORBIDDEN');
  });

  it('an admin creates a course for a teacher; teacher_id is required and must be an active teacher', async () => {
    const okRes = await ctx.api.post('/api/v1/courses').set(bearer(admin)).send({ code: 'MA101', title: 'Mathematics I', teacher_id: teacherB.id });
    expect(expectOk(okRes, 201).data.teacher_id).toBe(teacherB.id);

    expectValidation(await ctx.api.post('/api/v1/courses').set(bearer(admin)).send({ code: 'MA102', title: 'Mathematics II' }), 'body.teacher_id');
    expectValidation(
      await ctx.api.post('/api/v1/courses').set(bearer(admin)).send({ code: 'MA103', title: 'Mathematics III', teacher_id: s1.id }),
      'body.teacher_id',
    );
    const inactive = await makeUser({ role: 'teacher', is_active: false });
    expectValidation(
      await ctx.api.post('/api/v1/courses').set(bearer(admin)).send({ code: 'MA104', title: 'Mathematics IV', teacher_id: inactive.id }),
      'body.teacher_id',
    );
  });

  it('409 COURSE_CODE_EXISTS for a duplicate code (case-insensitive)', async () => {
    await makeCourse(teacherA, { code: 'PHY1' });
    expectError(await ctx.api.post('/api/v1/courses').set(bearer(teacherB)).send({ code: 'phy1', title: 'Physics Again' }), 409, 'COURSE_CODE_EXISTS');
  });

  it('validates the body', async () => {
    const res = await ctx.api.post('/api/v1/courses').set(bearer(teacherA)).send({ code: 'bad code!', title: 'ab', extra: 1 });
    expectValidation(res, 'body.code', 'body.title', 'body.extra');
  });

  it('403 for students, 401 without a token', async () => {
    expectError(await ctx.api.post('/api/v1/courses').set(bearer(s1)).send({ code: 'X1', title: 'Nope Course' }), 403, 'INSUFFICIENT_ROLE');
    expectError(await ctx.api.post('/api/v1/courses').send({ code: 'X1', title: 'Nope Course' }), 401, 'UNAUTHENTICATED');
  });
});

describe('GET /api/v1/courses', () => {
  let cA;
  let cB;
  beforeEach(async () => {
    cA = await makeCourse(teacherA, { code: 'ALG', title: 'Algorithms' });
    cB = await makeCourse(teacherB, { code: 'BIO', title: 'Biology Basics' });
    await makeCourse(teacherA, { code: 'OLD', title: 'Old Archived Course', is_archived: true });
    await enroll(cA, s1);
  });

  it('admin sees every course', async () => {
    const res = await ctx.api.get('/api/v1/courses').set(bearer(admin));
    expect(expectOk(res).meta.pagination.total).toBe(3);
  });

  it('a teacher sees only the courses they teach', async () => {
    const res = await ctx.api.get('/api/v1/courses').set(bearer(teacherA));
    expect(res.body.data.map((c) => c.code).sort()).toEqual(['ALG', 'OLD']);
  });

  it('a student sees only the courses they are enrolled in', async () => {
    const res = await ctx.api.get('/api/v1/courses').set(bearer(s1));
    expect(res.body.data.map((c) => c.id)).toEqual([cA.id]);
    const none = await ctx.api.get('/api/v1/courses').set(bearer(outsider));
    expect(none.body.data).toEqual([]);
  });

  it('students do not see draft assignments in the counts', async () => {
    await makeAssignment(cA, { status: 'draft' });
    await makeAssignment(cA, { status: 'published' });
    const asStudent = await ctx.api.get('/api/v1/courses').set(bearer(s1));
    expect(asStudent.body.data[0].assignment_count).toBe(1);
    const asTeacher = await ctx.api.get(`/api/v1/courses?search=ALG`).set(bearer(teacherA));
    expect(asTeacher.body.data[0].assignment_count).toBe(2);
    expect(asTeacher.body.data[0].student_count).toBe(1);
  });

  it('supports search, archive filter, teacher filter (admin), sorting and pagination', async () => {
    expect((await ctx.api.get('/api/v1/courses?search=bio').set(bearer(admin))).body.data.map((c) => c.id)).toEqual([cB.id]);
    expect((await ctx.api.get('/api/v1/courses?is_archived=true').set(bearer(admin))).body.data.map((c) => c.code)).toEqual(['OLD']);
    expect((await ctx.api.get(`/api/v1/courses?teacher_id=${teacherB.id}`).set(bearer(admin))).body.data.map((c) => c.id)).toEqual([cB.id]);
    const sorted = await ctx.api.get('/api/v1/courses?sort=code&order=asc&limit=2').set(bearer(admin));
    expect(sorted.body.data.map((c) => c.code)).toEqual(['ALG', 'BIO']);
    expect(sorted.body.meta.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
  });

  it('rejects invalid query parameters and requires a token', async () => {
    expectValidation(await ctx.api.get('/api/v1/courses?sort=teacher_id').set(bearer(admin)), 'query.sort');
    expectValidation(await ctx.api.get('/api/v1/courses?teacher_id=abc').set(bearer(admin)), 'query.teacher_id');
    expectError(await ctx.api.get('/api/v1/courses'), 401, 'UNAUTHENTICATED');
  });
});

describe('GET /api/v1/courses/:id', () => {
  let course;
  beforeEach(async () => {
    course = await makeCourse(teacherA, { code: 'NET', title: 'Networks' });
    await enroll(course, s1);
  });

  it('admin, the course teacher and an enrolled student can view it', async () => {
    for (const actor of [admin, teacherA, s1]) {
      const res = await ctx.api.get(`/api/v1/courses/${course.id}`).set(bearer(actor));
      expect(expectOk(res).data).toMatchObject({ id: course.id, code: 'NET', student_count: 1 });
    }
  });

  it('another teacher gets 403 NOT_COURSE_TEACHER; a non-enrolled student gets 403 NOT_ENROLLED', async () => {
    expectError(await ctx.api.get(`/api/v1/courses/${course.id}`).set(bearer(teacherB)), 403, 'NOT_COURSE_TEACHER');
    expectError(await ctx.api.get(`/api/v1/courses/${course.id}`).set(bearer(outsider)), 403, 'NOT_ENROLLED');
  });

  it('404 COURSE_NOT_FOUND, 400 for a malformed id, 401 without a token', async () => {
    expectError(await ctx.api.get(`/api/v1/courses/${randomId()}`).set(bearer(admin)), 404, 'COURSE_NOT_FOUND');
    expectValidation(await ctx.api.get('/api/v1/courses/xyz').set(bearer(admin)), 'params.id');
    expectError(await ctx.api.get(`/api/v1/courses/${course.id}`), 401, 'UNAUTHENTICATED');
  });
});

describe('PATCH /api/v1/courses/:id', () => {
  let course;
  beforeEach(async () => {
    course = await makeCourse(teacherA, { code: 'DB1', title: 'Databases' });
  });

  it('the course teacher can edit details and archive the course', async () => {
    const res = await ctx.api
      .patch(`/api/v1/courses/${course.id}`)
      .set(bearer(teacherA))
      .send({ title: 'Database Systems', description: 'SQL and more', is_archived: true, code: 'db-2' });
    expect(expectOk(res).data).toMatchObject({ title: 'Database Systems', description: 'SQL and more', is_archived: true, code: 'DB-2' });
  });

  it('only an admin can reassign the teacher', async () => {
    expectError(await ctx.api.patch(`/api/v1/courses/${course.id}`).set(bearer(teacherA)).send({ teacher_id: teacherB.id }), 403, 'FORBIDDEN');
    const res = await ctx.api.patch(`/api/v1/courses/${course.id}`).set(bearer(admin)).send({ teacher_id: teacherB.id });
    expect(expectOk(res).data.teacher.id).toBe(teacherB.id);
    // teacher A has lost access, teacher B gained it
    expectError(await ctx.api.get(`/api/v1/courses/${course.id}`).set(bearer(teacherA)), 403, 'NOT_COURSE_TEACHER');
    expect((await ctx.api.get(`/api/v1/courses/${course.id}`).set(bearer(teacherB))).status).toBe(200);
  });

  it('rejects reassigning to someone who is not an active teacher', async () => {
    expectValidation(await ctx.api.patch(`/api/v1/courses/${course.id}`).set(bearer(admin)).send({ teacher_id: s1.id }), 'body.teacher_id');
  });

  it('another teacher cannot edit (403) and students are blocked by role (403)', async () => {
    expectError(await ctx.api.patch(`/api/v1/courses/${course.id}`).set(bearer(teacherB)).send({ title: 'Hijacked Course' }), 403, 'NOT_COURSE_TEACHER');
    expectError(await ctx.api.patch(`/api/v1/courses/${course.id}`).set(bearer(s1)).send({ title: 'Hijacked Course' }), 403, 'INSUFFICIENT_ROLE');
  });

  it('validates input, rejects empty bodies, and reports duplicate codes', async () => {
    expectValidation(await ctx.api.patch(`/api/v1/courses/${course.id}`).set(bearer(teacherA)).send({}));
    expectValidation(await ctx.api.patch(`/api/v1/courses/${course.id}`).set(bearer(teacherA)).send({ is_archived: 'yes' }), 'body.is_archived');
    await makeCourse(teacherB, { code: 'TAKEN' });
    expectError(await ctx.api.patch(`/api/v1/courses/${course.id}`).set(bearer(teacherA)).send({ code: 'taken' }), 409, 'COURSE_CODE_EXISTS');
  });

  it('404 for an unknown course', async () => {
    expectError(await ctx.api.patch(`/api/v1/courses/${randomId()}`).set(bearer(admin)).send({ title: 'Anything Here' }), 404, 'COURSE_NOT_FOUND');
  });
});

describe('DELETE /api/v1/courses/:id', () => {
  it('the course teacher can delete an empty course (enrollments are removed with it)', async () => {
    const course = await makeCourse(teacherA);
    await enroll(course, s1);
    expect((await ctx.api.delete(`/api/v1/courses/${course.id}`).set(bearer(teacherA))).status).toBe(204);
    expectError(await ctx.api.get(`/api/v1/courses/${course.id}`).set(bearer(admin)), 404, 'COURSE_NOT_FOUND');
    const { rows } = await ctx.db.query('SELECT 1 FROM enrollments WHERE course_id = $1', [course.id]);
    expect(rows).toHaveLength(0);
  });

  it('409 HAS_DEPENDENCIES when the course still has assignments', async () => {
    const course = await makeCourse(teacherA);
    await makeAssignment(course);
    const error = expectError(await ctx.api.delete(`/api/v1/courses/${course.id}`).set(bearer(admin)), 409, 'HAS_DEPENDENCIES');
    expect(error.details.dependencies.assignments).toBe(1);
  });

  it('admin can delete any empty course; other teachers and students cannot', async () => {
    const course = await makeCourse(teacherA);
    expectError(await ctx.api.delete(`/api/v1/courses/${course.id}`).set(bearer(teacherB)), 403, 'NOT_COURSE_TEACHER');
    expectError(await ctx.api.delete(`/api/v1/courses/${course.id}`).set(bearer(s1)), 403, 'INSUFFICIENT_ROLE');
    expect((await ctx.api.delete(`/api/v1/courses/${course.id}`).set(bearer(admin))).status).toBe(204);
  });

  it('404 for an unknown course', async () => {
    expectError(await ctx.api.delete(`/api/v1/courses/${randomId()}`).set(bearer(admin)), 404, 'COURSE_NOT_FOUND');
  });
});

describe('GET /api/v1/courses/:id/students', () => {
  it('lists the roster with pagination and search for the course teacher and admin', async () => {
    const course = await makeCourse(teacherA);
    await enroll(course, s1, s2);
    for (const actor of [teacherA, admin]) {
      const res = await ctx.api.get(`/api/v1/courses/${course.id}/students`).set(bearer(actor));
      const body = expectOk(res);
      expect(body.data.map((s) => s.name)).toEqual(['Student One', 'Student Two']);
      expect(body.data[0]).toMatchObject({ id: s1.id, email: s1.email, roll_number: 'R1' });
      expect(body.data[0].enrolled_at).toBeTruthy();
      expect(body.data[0].password_hash).toBeUndefined();
    }
    const searched = await ctx.api.get(`/api/v1/courses/${course.id}/students?search=r2`).set(bearer(teacherA));
    expect(searched.body.data.map((s) => s.id)).toEqual([s2.id]);
  });

  it('other teachers and all students are refused', async () => {
    const course = await makeCourse(teacherA);
    await enroll(course, s1);
    expectError(await ctx.api.get(`/api/v1/courses/${course.id}/students`).set(bearer(teacherB)), 403, 'NOT_COURSE_TEACHER');
    expectError(await ctx.api.get(`/api/v1/courses/${course.id}/students`).set(bearer(s1)), 403, 'INSUFFICIENT_ROLE');
  });
});

describe('POST /api/v1/courses/:id/students', () => {
  it('bulk-enrolls by id and email and reports enrolled / already enrolled / not found', async () => {
    const course = await makeCourse(teacherA);
    const inactive = await makeUser({ role: 'student', is_active: false });
    const res = await ctx.api
      .post(`/api/v1/courses/${course.id}/students`)
      .set(bearer(teacherA))
      .send({ student_ids: [s1.id, teacherB.id, inactive.id, s1.id], emails: [s2.email.toUpperCase(), 'ghost@test.dev'] });
    const body = expectOk(res, 201);
    expect(body.data.enrolled.map((s) => s.id).sort()).toEqual([s1.id, s2.id].sort());
    expect(body.data.already_enrolled).toEqual([]);
    expect(body.data.not_found.sort()).toEqual([teacherB.id, inactive.id, 'ghost@test.dev'].sort());

    const again = await ctx.api.post(`/api/v1/courses/${course.id}/students`).set(bearer(teacherA)).send({ student_ids: [s1.id] });
    const againBody = expectOk(again, 200);
    expect(againBody.data.enrolled).toEqual([]);
    expect(againBody.data.already_enrolled.map((s) => s.id)).toEqual([s1.id]);
  });

  it('enrolled students can now see the course', async () => {
    const course = await makeCourse(teacherA);
    expectError(await ctx.api.get(`/api/v1/courses/${course.id}`).set(bearer(s1)), 403, 'NOT_ENROLLED');
    await ctx.api.post(`/api/v1/courses/${course.id}/students`).set(bearer(admin)).send({ emails: [s1.email] });
    expect((await ctx.api.get(`/api/v1/courses/${course.id}`).set(bearer(s1))).status).toBe(200);
  });

  it('409 COURSE_ARCHIVED for an archived course', async () => {
    const course = await makeCourse(teacherA, { is_archived: true });
    expectError(await ctx.api.post(`/api/v1/courses/${course.id}/students`).set(bearer(teacherA)).send({ student_ids: [s1.id] }), 409, 'COURSE_ARCHIVED');
  });

  it('validates the body', async () => {
    const course = await makeCourse(teacherA);
    expectValidation(await ctx.api.post(`/api/v1/courses/${course.id}/students`).set(bearer(teacherA)).send({}));
    expectValidation(
      await ctx.api.post(`/api/v1/courses/${course.id}/students`).set(bearer(teacherA)).send({ student_ids: ['nope'], emails: ['bad'] }),
      'body.student_ids.0',
      'body.emails.0',
    );
    const tooMany = Array.from({ length: 101 }, () => randomId());
    expectValidation(await ctx.api.post(`/api/v1/courses/${course.id}/students`).set(bearer(teacherA)).send({ student_ids: tooMany }), 'body.student_ids');
  });

  it('other teachers and students are refused', async () => {
    const course = await makeCourse(teacherA);
    expectError(await ctx.api.post(`/api/v1/courses/${course.id}/students`).set(bearer(teacherB)).send({ student_ids: [s1.id] }), 403, 'NOT_COURSE_TEACHER');
    expectError(await ctx.api.post(`/api/v1/courses/${course.id}/students`).set(bearer(s1)).send({ student_ids: [s1.id] }), 403, 'INSUFFICIENT_ROLE');
  });
});

describe('DELETE /api/v1/courses/:id/students/:studentId', () => {
  it('removes a student, who then loses access to the course', async () => {
    const course = await makeCourse(teacherA);
    await enroll(course, s1);
    expect((await ctx.api.delete(`/api/v1/courses/${course.id}/students/${s1.id}`).set(bearer(teacherA))).status).toBe(204);
    expectError(await ctx.api.get(`/api/v1/courses/${course.id}`).set(bearer(s1)), 403, 'NOT_ENROLLED');
  });

  it('404 ENROLLMENT_NOT_FOUND when the student is not enrolled; 400 for malformed ids', async () => {
    const course = await makeCourse(teacherA);
    expectError(await ctx.api.delete(`/api/v1/courses/${course.id}/students/${s2.id}`).set(bearer(teacherA)), 404, 'ENROLLMENT_NOT_FOUND');
    expectValidation(await ctx.api.delete(`/api/v1/courses/${course.id}/students/not-a-uuid`).set(bearer(teacherA)), 'params.studentId');
  });

  it('other teachers and students are refused', async () => {
    const course = await makeCourse(teacherA);
    await enroll(course, s1);
    expectError(await ctx.api.delete(`/api/v1/courses/${course.id}/students/${s1.id}`).set(bearer(teacherB)), 403, 'NOT_COURSE_TEACHER');
    expectError(await ctx.api.delete(`/api/v1/courses/${course.id}/students/${s1.id}`).set(bearer(s1)), 403, 'INSUFFICIENT_ROLE');
  });
});
