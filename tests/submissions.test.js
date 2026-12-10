import { after, before, beforeEach, describe, it } from 'node:test';
import { expect } from 'expect';
import { setStorage } from '../src/storage/index.js';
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
let teacher;
let otherTeacher;
let s1;
let s2;
let outsider;
let course;
let assignment;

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
  course = await makeCourse(teacher, { code: 'OS', title: 'Operating Systems' });
  await enroll(course, s1, s2);
  assignment = await makeAssignment(course, { title: 'Scheduler Lab', due_at: inDays(3), max_points: 50 });
});

const submitUrl = (a = assignment) => `/api/v1/assignments/${a.id}/submissions`;
const PDF = Buffer.from('%PDF-1.4\n% fake pdf for tests\n');

/** superagent parser that returns the raw response bytes. */
const binary = (res, cb) => {
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe('POST /api/v1/assignments/:id/submissions', () => {
  it('accepts a JSON text submission', async () => {
    const res = await ctx.api.post(submitUrl()).set(bearer(s1)).send({ content_text: '  My answer  ' });
    const body = expectOk(res, 201);
    expect(body.data).toMatchObject({
      assignment_id: assignment.id,
      student_id: s1.id,
      content_text: 'My answer',
      link_url: null,
      status: 'submitted',
      grade: null,
      is_late: false,
      files: [],
      assignment: { id: assignment.id, title: 'Scheduler Lab', max_points: 50 },
      student: { id: s1.id, name: 'Student One' },
    });
  });

  it('accepts multipart uploads (files + text) and stores the files', async () => {
    const res = await ctx.api
      .post(submitUrl())
      .set(bearer(s1))
      .field('content_text', 'See attached report')
      .field('link_url', 'https://github.com/example/repo')
      .attach('files', PDF, { filename: 'report.pdf', contentType: 'application/pdf' })
      .attach('files', Buffer.from('print("hi")'), { filename: 'main.py', contentType: 'text/x-python' });
    const body = expectOk(res, 201);
    expect(body.data.files).toHaveLength(2);
    expect(body.data.files[0]).toMatchObject({ original_name: 'report.pdf', mime_type: 'application/pdf', size_bytes: PDF.length });
    expect(body.data.files[0].storage_path).toBeUndefined(); // internal path is never exposed
    expect(body.data.link_url).toBe('https://github.com/example/repo');
    expect(ctx.storage.size).toBe(2);
  });

  it('keeps non-ASCII file names', async () => {
    const res = await ctx.api.post(submitUrl()).set(bearer(s1)).attach('files', PDF, { filename: 'résumé-final.pdf', contentType: 'application/pdf' });
    expect(expectOk(res, 201).data.files[0].original_name).toBe('résumé-final.pdf');
  });

  it('accepts a link-only submission but rejects unsafe or invalid URLs', async () => {
    expect((await ctx.api.post(submitUrl()).set(bearer(s1)).send({ link_url: 'https://drive.example.com/file' })).status).toBe(201);
    expectValidation(await ctx.api.post(submitUrl()).set(bearer(s2)).send({ link_url: 'javascript:alert(1)' }), 'body.link_url');
    expectValidation(await ctx.api.post(submitUrl()).set(bearer(s2)).send({ link_url: 'not a url' }), 'body.link_url');
  });

  it('rejects an empty submission', async () => {
    expectValidation(await ctx.api.post(submitUrl()).set(bearer(s1)).send({}), 'body');
    expectValidation(await ctx.api.post(submitUrl()).set(bearer(s1)).send({ content_text: '   ' }), 'body');
  });

  it('rejects unknown fields', async () => {
    expectValidation(await ctx.api.post(submitUrl()).set(bearer(s1)).send({ content_text: 'x', grade: 50 }), 'body.grade');
  });

  it('enforces upload rules: type (415), size (413), count and field name (400)', async () => {
    expectError(
      await ctx.api.post(submitUrl()).set(bearer(s1)).attach('files', Buffer.from('MZ'), { filename: 'virus.exe' }),
      415,
      'UNSUPPORTED_FILE_TYPE',
    );
    expectError(
      await ctx.api.post(submitUrl()).set(bearer(s1)).attach('files', Buffer.alloc(1.2 * 1024 * 1024), { filename: 'big.pdf' }),
      413,
      'FILE_TOO_LARGE',
    );
    const tooMany = ctx.api.post(submitUrl()).set(bearer(s1));
    for (let i = 0; i < 4; i += 1) tooMany.attach('files', PDF, { filename: `f${i}.pdf` });
    expectError(await tooMany, 400, 'FILE_LIMIT_EXCEEDED');
    expectError(
      await ctx.api.post(submitUrl()).set(bearer(s1)).attach('attachment', PDF, { filename: 'a.pdf' }),
      400,
      'FILE_LIMIT_EXCEEDED',
    );
    expect(ctx.storage.size).toBe(0);
  });

  it('409 ALREADY_SUBMITTED for a second submission (points to the existing one)', async () => {
    const first = await ctx.api.post(submitUrl()).set(bearer(s1)).send({ content_text: 'first' });
    const error = expectError(await ctx.api.post(submitUrl()).set(bearer(s1)).send({ content_text: 'second' }), 409, 'ALREADY_SUBMITTED');
    expect(error.details.submission_id).toBe(first.body.data.id);
  });

  it('enforces the deadline: blocked when late is not allowed, flagged is_late when it is', async () => {
    const strict = await makeAssignment(course, { due_at: inDays(-1), allow_late: false });
    expectError(await ctx.api.post(submitUrl(strict)).set(bearer(s1)).send({ content_text: 'late' }), 409, 'DEADLINE_PASSED');

    const lenient = await makeAssignment(course, { due_at: inDays(-1), allow_late: true });
    const res = await ctx.api.post(submitUrl(lenient)).set(bearer(s1)).send({ content_text: 'late but allowed' });
    expect(expectOk(res, 201).data.is_late).toBe(true);
  });

  it('409 ASSIGNMENT_CLOSED and COURSE_ARCHIVED; 404 for drafts', async () => {
    const closed = await makeAssignment(course, { status: 'closed' });
    expectError(await ctx.api.post(submitUrl(closed)).set(bearer(s1)).send({ content_text: 'x' }), 409, 'ASSIGNMENT_CLOSED');

    const draft = await makeAssignment(course, { status: 'draft' });
    expectError(await ctx.api.post(submitUrl(draft)).set(bearer(s1)).send({ content_text: 'x' }), 404, 'ASSIGNMENT_NOT_FOUND');

    const archivedCourse = await makeCourse(teacher, { is_archived: true });
    await enroll(archivedCourse, s1);
    const inArchived = await makeAssignment(archivedCourse);
    expectError(await ctx.api.post(submitUrl(inArchived)).set(bearer(s1)).send({ content_text: 'x' }), 409, 'COURSE_ARCHIVED');
  });

  it('403 NOT_ENROLLED for students outside the course; 403 for teachers/admins; 401 anonymous', async () => {
    expectError(await ctx.api.post(submitUrl()).set(bearer(outsider)).send({ content_text: 'x' }), 403, 'NOT_ENROLLED');
    expectError(await ctx.api.post(submitUrl()).set(bearer(teacher)).send({ content_text: 'x' }), 403, 'INSUFFICIENT_ROLE');
    expectError(await ctx.api.post(submitUrl()).set(bearer(admin)).send({ content_text: 'x' }), 403, 'INSUFFICIENT_ROLE');
    expectError(await ctx.api.post(submitUrl()).send({ content_text: 'x' }), 401, 'UNAUTHENTICATED');
  });

  it('404 for an unknown assignment', async () => {
    expectError(await ctx.api.post(`/api/v1/assignments/${randomId()}/submissions`).set(bearer(s1)).send({ content_text: 'x' }), 404, 'ASSIGNMENT_NOT_FOUND');
  });

  it('returns 502 STORAGE_ERROR and saves nothing when file storage fails', async () => {
    setStorage({
      upload: async () => {
        throw new Error('bucket offline');
      },
      download: async () => Buffer.alloc(0),
      remove: async () => {},
    });
    try {
      const res = await ctx.api.post(submitUrl()).set(bearer(s1)).attach('files', PDF, { filename: 'a.pdf' });
      expectError(res, 502, 'STORAGE_ERROR');
      const { rows } = await ctx.db.query('SELECT 1 FROM submissions');
      expect(rows).toHaveLength(0);
    } finally {
      setStorage(ctx.storage);
    }
  });
});

describe('GET /api/v1/submissions', () => {
  let other;
  beforeEach(async () => {
    other = await makeAssignment(course, { title: 'Second Lab', due_at: inDays(1) });
    await makeSubmission(assignment, s1, { status: 'graded', grade: 45 });
    await makeSubmission(assignment, s2, { submitted_at: inDays(5) }); // late
    await makeSubmission(other, s1);
    const foreignCourse = await makeCourse(otherTeacher);
    await enroll(foreignCourse, outsider);
    await makeSubmission(await makeAssignment(foreignCourse), outsider);
  });

  it('students see only their own submissions', async () => {
    const res = await ctx.api.get('/api/v1/submissions').set(bearer(s1));
    const body = expectOk(res);
    expect(body.meta.pagination.total).toBe(2);
    expect(body.data.every((s) => s.student_id === s1.id)).toBe(true);
    // a student cannot widen the scope with student_id
    const sneaky = await ctx.api.get(`/api/v1/submissions?student_id=${s2.id}`).set(bearer(s1));
    expect(sneaky.body.data.every((s) => s.student_id === s1.id)).toBe(true);
  });

  it('teachers see submissions of their own courses only; admin sees all', async () => {
    expect((await ctx.api.get('/api/v1/submissions').set(bearer(teacher))).body.meta.pagination.total).toBe(3);
    expect((await ctx.api.get('/api/v1/submissions').set(bearer(otherTeacher))).body.meta.pagination.total).toBe(1);
    expect((await ctx.api.get('/api/v1/submissions').set(bearer(admin))).body.meta.pagination.total).toBe(4);
  });

  it('list items carry summaries but not the full text', async () => {
    const res = await ctx.api.get(`/api/v1/submissions?assignment_id=${assignment.id}&student_id=${s1.id}`).set(bearer(teacher));
    const [item] = res.body.data;
    expect(item).toMatchObject({ status: 'graded', grade: 45, file_count: 0, is_late: false, student: { id: s1.id }, assignment: { id: assignment.id } });
    expect(item.content_text).toBeUndefined();
  });

  it('filters by assignment, course, student, status and lateness', async () => {
    const get = (qs) => ctx.api.get(`/api/v1/submissions?${qs}`).set(bearer(teacher));
    expect((await get(`assignment_id=${assignment.id}`)).body.meta.pagination.total).toBe(2);
    expect((await get(`course_id=${course.id}`)).body.meta.pagination.total).toBe(3);
    expect((await get(`student_id=${s2.id}`)).body.meta.pagination.total).toBe(1);
    expect((await get('status=graded')).body.data.map((s) => s.grade)).toEqual([45]);
    expect((await get('is_late=true')).body.data.map((s) => s.student_id)).toEqual([s2.id]);
    expect((await get('is_late=false')).body.meta.pagination.total).toBe(2);
  });

  it('rejects invalid filters and requires a token', async () => {
    expectValidation(await ctx.api.get('/api/v1/submissions?status=late').set(bearer(admin)), 'query.status');
    expectValidation(await ctx.api.get('/api/v1/submissions?assignment_id=1').set(bearer(admin)), 'query.assignment_id');
    expectError(await ctx.api.get('/api/v1/submissions'), 401, 'UNAUTHENTICATED');
  });
});

describe('GET /api/v1/submissions/:id', () => {
  it('the owner, the course teacher and admin can view full details', async () => {
    const created = await ctx.api.post(submitUrl()).set(bearer(s1)).field('content_text', 'Full answer').attach('files', PDF, { filename: 'answer.pdf' });
    const id = created.body.data.id;
    for (const actor of [s1, teacher, admin]) {
      const res = await ctx.api.get(`/api/v1/submissions/${id}`).set(bearer(actor));
      expect(expectOk(res).data).toMatchObject({ id, content_text: 'Full answer', course: { id: course.id } });
      expect(res.body.data.files).toHaveLength(1);
    }
  });

  it('other students and other teachers are refused', async () => {
    const sub = await makeSubmission(assignment, s1);
    expectError(await ctx.api.get(`/api/v1/submissions/${sub.id}`).set(bearer(s2)), 403, 'NOT_SUBMISSION_OWNER');
    expectError(await ctx.api.get(`/api/v1/submissions/${sub.id}`).set(bearer(otherTeacher)), 403, 'NOT_COURSE_TEACHER');
  });

  it('404 SUBMISSION_NOT_FOUND and 400 for malformed ids', async () => {
    expectError(await ctx.api.get(`/api/v1/submissions/${randomId()}`).set(bearer(admin)), 404, 'SUBMISSION_NOT_FOUND');
    expectValidation(await ctx.api.get('/api/v1/submissions/abc').set(bearer(admin)), 'params.id');
  });
});

describe('PATCH /api/v1/submissions/:id', () => {
  it('the owner updates their work before the deadline (submitted_at moves forward)', async () => {
    const sub = await makeSubmission(assignment, s1, { submitted_at: new Date(Date.now() - 60_000), link_url: 'https://old.example.com' });
    const res = await ctx.api.patch(`/api/v1/submissions/${sub.id}`).set(bearer(s1)).send({ content_text: 'Improved answer', link_url: null });
    const body = expectOk(res);
    expect(body.data).toMatchObject({ content_text: 'Improved answer', link_url: null, status: 'submitted' });
    expect(new Date(body.data.submitted_at) > new Date(sub.submitted_at)).toBe(true);
  });

  it('refuses to leave a submission with no content', async () => {
    const sub = await makeSubmission(assignment, s1, { content_text: 'only text' });
    expectError(await ctx.api.patch(`/api/v1/submissions/${sub.id}`).set(bearer(s1)).send({ content_text: null }), 409, 'EMPTY_SUBMISSION');
  });

  it('409 SUBMISSION_GRADED after grading, 409 DEADLINE_PASSED after the deadline', async () => {
    const graded = await makeSubmission(assignment, s1, { status: 'graded', grade: 40 });
    expectError(await ctx.api.patch(`/api/v1/submissions/${graded.id}`).set(bearer(s1)).send({ content_text: 'change' }), 409, 'SUBMISSION_GRADED');

    const sub = await makeSubmission(assignment, s2);
    await ctx.db.query("UPDATE assignments SET due_at = now() - interval '1 hour' WHERE id = $1", [assignment.id]);
    expectError(await ctx.api.patch(`/api/v1/submissions/${sub.id}`).set(bearer(s2)).send({ content_text: 'too late' }), 409, 'DEADLINE_PASSED');
  });

  it('only the owning student may edit', async () => {
    const sub = await makeSubmission(assignment, s1);
    expectError(await ctx.api.patch(`/api/v1/submissions/${sub.id}`).set(bearer(s2)).send({ content_text: 'x' }), 403, 'NOT_SUBMISSION_OWNER');
    expectError(await ctx.api.patch(`/api/v1/submissions/${sub.id}`).set(bearer(teacher)).send({ content_text: 'x' }), 403, 'INSUFFICIENT_ROLE');
    expectError(await ctx.api.patch(`/api/v1/submissions/${sub.id}`).set(bearer(admin)).send({ content_text: 'x' }), 403, 'INSUFFICIENT_ROLE');
  });

  it('validates the body; 404 for unknown ids', async () => {
    const sub = await makeSubmission(assignment, s1);
    expectValidation(await ctx.api.patch(`/api/v1/submissions/${sub.id}`).set(bearer(s1)).send({}));
    expectValidation(await ctx.api.patch(`/api/v1/submissions/${sub.id}`).set(bearer(s1)).send({ link_url: 'ftp://x.y' }), 'body.link_url');
    expectValidation(await ctx.api.patch(`/api/v1/submissions/${sub.id}`).set(bearer(s1)).send({ status: 'graded' }), 'body.status');
    expectError(await ctx.api.patch(`/api/v1/submissions/${randomId()}`).set(bearer(s1)).send({ content_text: 'x' }), 404, 'SUBMISSION_NOT_FOUND');
  });
});

describe('DELETE /api/v1/submissions/:id', () => {
  it('the owner withdraws ungraded work; its stored files are removed too', async () => {
    const created = await ctx.api.post(submitUrl()).set(bearer(s1)).attach('files', PDF, { filename: 'a.pdf' });
    expect(ctx.storage.size).toBe(1);
    expect((await ctx.api.delete(`/api/v1/submissions/${created.body.data.id}`).set(bearer(s1))).status).toBe(204);
    expect(ctx.storage.size).toBe(0);
    // and can now submit again
    expect((await ctx.api.post(submitUrl()).set(bearer(s1)).send({ content_text: 'fresh start' })).status).toBe(201);
  });

  it('students cannot withdraw graded work or after the deadline; admins can delete anything', async () => {
    const graded = await makeSubmission(assignment, s1, { status: 'graded', grade: 30 });
    expectError(await ctx.api.delete(`/api/v1/submissions/${graded.id}`).set(bearer(s1)), 409, 'SUBMISSION_GRADED');
    expect((await ctx.api.delete(`/api/v1/submissions/${graded.id}`).set(bearer(admin))).status).toBe(204);

    const past = await makeAssignment(course, { due_at: inDays(-1) });
    const late = await makeSubmission(past, s2);
    expectError(await ctx.api.delete(`/api/v1/submissions/${late.id}`).set(bearer(s2)), 409, 'DEADLINE_PASSED');
  });

  it('teachers and other students are refused; unknown ids 404', async () => {
    const sub = await makeSubmission(assignment, s1);
    expectError(await ctx.api.delete(`/api/v1/submissions/${sub.id}`).set(bearer(teacher)), 403, 'INSUFFICIENT_ROLE');
    expectError(await ctx.api.delete(`/api/v1/submissions/${sub.id}`).set(bearer(s2)), 403, 'NOT_SUBMISSION_OWNER');
    expectError(await ctx.api.delete(`/api/v1/submissions/${randomId()}`).set(bearer(admin)), 404, 'SUBMISSION_NOT_FOUND');
  });
});

describe('POST /api/v1/submissions/:id/files', () => {
  it('the owner adds files up to the per-submission limit', async () => {
    const created = await ctx.api.post(submitUrl()).set(bearer(s1)).attach('files', PDF, { filename: 'one.pdf' });
    const id = created.body.data.id;

    const res = await ctx.api.post(`/api/v1/submissions/${id}/files`).set(bearer(s1)).attach('files', PDF, { filename: 'two.pdf' }).attach('files', PDF, { filename: 'three.pdf' });
    expect(expectOk(res, 201).data.files.map((f) => f.original_name)).toEqual(['one.pdf', 'two.pdf', 'three.pdf']);

    const over = await ctx.api.post(`/api/v1/submissions/${id}/files`).set(bearer(s1)).attach('files', PDF, { filename: 'four.pdf' });
    expectError(over, 400, 'FILE_LIMIT_EXCEEDED');
    expect(ctx.storage.size).toBe(3);
  });

  it('400 NO_FILES when nothing is attached; extra fields are rejected', async () => {
    const sub = await makeSubmission(assignment, s1);
    expectError(await ctx.api.post(`/api/v1/submissions/${sub.id}/files`).set(bearer(s1)).send({}), 400, 'NO_FILES');
    expectValidation(
      await ctx.api.post(`/api/v1/submissions/${sub.id}/files`).set(bearer(s1)).field('grade', '50').attach('files', PDF, { filename: 'x.pdf' }),
      'body.grade',
    );
  });

  it('409 once graded; only the owner may add files', async () => {
    const graded = await makeSubmission(assignment, s1, { status: 'graded', grade: 10 });
    expectError(await ctx.api.post(`/api/v1/submissions/${graded.id}/files`).set(bearer(s1)).attach('files', PDF, { filename: 'x.pdf' }), 409, 'SUBMISSION_GRADED');
    const sub = await makeSubmission(assignment, s2);
    expectError(await ctx.api.post(`/api/v1/submissions/${sub.id}/files`).set(bearer(s1)).attach('files', PDF, { filename: 'x.pdf' }), 403, 'NOT_SUBMISSION_OWNER');
    expectError(await ctx.api.post(`/api/v1/submissions/${sub.id}/files`).set(bearer(teacher)).attach('files', PDF, { filename: 'x.pdf' }), 403, 'INSUFFICIENT_ROLE');
  });
});

describe('GET /api/v1/submissions/:id/files/:fileId', () => {
  it('streams the original file with the right headers to owner, teacher and admin', async () => {
    const created = await ctx.api.post(submitUrl()).set(bearer(s1)).attach('files', PDF, { filename: 'lab report.pdf', contentType: 'application/pdf' });
    const { id, files } = created.body.data;
    for (const actor of [s1, teacher, admin]) {
      const res = await ctx.api.get(`/api/v1/submissions/${id}/files/${files[0].id}`).set(bearer(actor)).buffer(true).parse(binary);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/application\/pdf/);
      expect(res.headers['content-disposition']).toContain('attachment');
      expect(res.headers['content-disposition']).toContain("filename*=UTF-8''lab%20report.pdf");
      expect(Buffer.compare(res.body, PDF)).toBe(0);
    }
  });

  it('other students and other teachers are refused', async () => {
    const created = await ctx.api.post(submitUrl()).set(bearer(s1)).attach('files', PDF, { filename: 'a.pdf' });
    const url = `/api/v1/submissions/${created.body.data.id}/files/${created.body.data.files[0].id}`;
    expectError(await ctx.api.get(url).set(bearer(s2)), 403, 'NOT_SUBMISSION_OWNER');
    expectError(await ctx.api.get(url).set(bearer(otherTeacher)), 403, 'NOT_COURSE_TEACHER');
  });

  it('404 FILE_NOT_FOUND for a file of another submission or missing content', async () => {
    const mine = await ctx.api.post(submitUrl()).set(bearer(s1)).attach('files', PDF, { filename: 'a.pdf' });
    const theirs = await ctx.api.post(submitUrl()).set(bearer(s2)).attach('files', PDF, { filename: 'b.pdf' });
    // s2's file id used under s1's submission
    expectError(await ctx.api.get(`/api/v1/submissions/${mine.body.data.id}/files/${theirs.body.data.files[0].id}`).set(bearer(admin)), 404, 'FILE_NOT_FOUND');
    expectError(await ctx.api.get(`/api/v1/submissions/${mine.body.data.id}/files/${randomId()}`).set(bearer(admin)), 404, 'FILE_NOT_FOUND');

    ctx.storage.files.clear(); // row exists but the object is gone from storage
    expectError(await ctx.api.get(`/api/v1/submissions/${mine.body.data.id}/files/${mine.body.data.files[0].id}`).set(bearer(s1)), 404, 'FILE_NOT_FOUND');
  });
});

describe('DELETE /api/v1/submissions/:id/files/:fileId', () => {
  it('the owner removes a file (and its stored object)', async () => {
    const created = await ctx.api.post(submitUrl()).set(bearer(s1)).field('content_text', 'text too').attach('files', PDF, { filename: 'a.pdf' });
    const { id, files } = created.body.data;
    expect((await ctx.api.delete(`/api/v1/submissions/${id}/files/${files[0].id}`).set(bearer(s1))).status).toBe(204);
    expect(ctx.storage.size).toBe(0);
    expect((await ctx.api.get(`/api/v1/submissions/${id}`).set(bearer(s1))).body.data.files).toEqual([]);
  });

  it('refuses to remove the only content of a submission', async () => {
    const created = await ctx.api.post(submitUrl()).set(bearer(s1)).attach('files', PDF, { filename: 'only.pdf' });
    const { id, files } = created.body.data;
    expectError(await ctx.api.delete(`/api/v1/submissions/${id}/files/${files[0].id}`).set(bearer(s1)), 409, 'EMPTY_SUBMISSION');
  });

  it('404 for unknown files; only the owner may remove files', async () => {
    const created = await ctx.api.post(submitUrl()).set(bearer(s1)).field('content_text', 't').attach('files', PDF, { filename: 'a.pdf' });
    const { id, files } = created.body.data;
    expectError(await ctx.api.delete(`/api/v1/submissions/${id}/files/${randomId()}`).set(bearer(s1)), 404, 'FILE_NOT_FOUND');
    expectError(await ctx.api.delete(`/api/v1/submissions/${id}/files/${files[0].id}`).set(bearer(teacher)), 403, 'INSUFFICIENT_ROLE');
    expectError(await ctx.api.delete(`/api/v1/submissions/${id}/files/${files[0].id}`).set(bearer(s2)), 403, 'NOT_SUBMISSION_OWNER');
  });
});

describe('PATCH /api/v1/submissions/:id/grade', () => {
  it('the course teacher grades with feedback, and can re-grade', async () => {
    const sub = await makeSubmission(assignment, s1);
    const res = await ctx.api.patch(`/api/v1/submissions/${sub.id}/grade`).set(bearer(teacher)).send({ grade: 42.5, feedback: 'Good work' });
    const body = expectOk(res);
    expect(body.data).toMatchObject({ status: 'graded', grade: 42.5, feedback: 'Good work', graded_by: teacher.id });
    expect(body.data.graded_at).toBeTruthy();

    const regrade = await ctx.api.patch(`/api/v1/submissions/${sub.id}/grade`).set(bearer(teacher)).send({ grade: 47 });
    expect(expectOk(regrade).data).toMatchObject({ grade: 47, feedback: 'Good work' }); // feedback kept when omitted
    const cleared = await ctx.api.patch(`/api/v1/submissions/${sub.id}/grade`).set(bearer(teacher)).send({ grade: 47, feedback: null });
    expect(cleared.body.data.feedback).toBeNull();
  });

  it('the student sees the grade and can no longer change the submission', async () => {
    const sub = await makeSubmission(assignment, s1);
    await ctx.api.patch(`/api/v1/submissions/${sub.id}/grade`).set(bearer(teacher)).send({ grade: 50, feedback: 'Perfect' });
    const mine = await ctx.api.get(`/api/v1/submissions/${sub.id}`).set(bearer(s1));
    expect(mine.body.data).toMatchObject({ grade: 50, feedback: 'Perfect', status: 'graded' });
    expectError(await ctx.api.patch(`/api/v1/submissions/${sub.id}`).set(bearer(s1)).send({ content_text: 'edit' }), 409, 'SUBMISSION_GRADED');
  });

  it('validates the grade against max_points and format', async () => {
    const sub = await makeSubmission(assignment, s1);
    expectValidation(await ctx.api.patch(`/api/v1/submissions/${sub.id}/grade`).set(bearer(teacher)).send({ grade: 51 }), 'body.grade');
    expectValidation(await ctx.api.patch(`/api/v1/submissions/${sub.id}/grade`).set(bearer(teacher)).send({ grade: -1 }), 'body.grade');
    expectValidation(await ctx.api.patch(`/api/v1/submissions/${sub.id}/grade`).set(bearer(teacher)).send({ grade: 10.555 }), 'body.grade');
    expectValidation(await ctx.api.patch(`/api/v1/submissions/${sub.id}/grade`).set(bearer(teacher)).send({ grade: '40' }), 'body.grade');
    expectValidation(await ctx.api.patch(`/api/v1/submissions/${sub.id}/grade`).set(bearer(teacher)).send({}), 'body.grade');
  });

  it('admin may grade; other teachers and students may not', async () => {
    const sub = await makeSubmission(assignment, s1);
    expectError(await ctx.api.patch(`/api/v1/submissions/${sub.id}/grade`).set(bearer(otherTeacher)).send({ grade: 10 }), 403, 'NOT_COURSE_TEACHER');
    expectError(await ctx.api.patch(`/api/v1/submissions/${sub.id}/grade`).set(bearer(s1)).send({ grade: 50 }), 403, 'INSUFFICIENT_ROLE');
    expect((await ctx.api.patch(`/api/v1/submissions/${sub.id}/grade`).set(bearer(admin)).send({ grade: 20 })).status).toBe(200);
    expectError(await ctx.api.patch(`/api/v1/submissions/${randomId()}/grade`).set(bearer(admin)).send({ grade: 20 }), 404, 'SUBMISSION_NOT_FOUND');
  });
});
