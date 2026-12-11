/**
 * npm run postman:generate
 * Builds postman/Assignment-Submission-API.postman_collection.json (Postman v2.1) and the local environment.
 * The collection runs top-to-bottom in Postman's Collection Runner (or Newman): it logs in, creates data,
 * saves tokens/ids into collection variables, and asserts the response of every request.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEMO_ACCOUNTS } from './lib/demo-accounts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'postman');
export const COLLECTION_FILE = path.join(OUT_DIR, 'Assignment-Submission-API.postman_collection.json');
export const ENVIRONMENT_FILE = path.join(OUT_DIR, 'local.postman_environment.json');
export const PRODUCTION_ENVIRONMENT_FILE = path.join(OUT_DIR, 'production.postman_environment.json');

// ---- test-script helpers ------------------------------------------------------
const status = (code) => `pm.test("Status code is ${code}", function () { pm.response.to.have.status(${code}); });`;
const success = `pm.test("success is true", function () { pm.expect(pm.response.json().success).to.eql(true); });`;
const errorCode = (code) =>
  `pm.test("Error code is ${code}", function () { pm.expect(pm.response.json().error.code).to.eql("${code}"); });`;
const check = (title, expr) => `pm.test(${JSON.stringify(title)}, function () { const body = pm.response.json(); ${expr} });`;
/** Save values only when the request succeeded with the expected status. */
const saveOn = (code, pairs) =>
  `if (pm.response.code === ${code}) { const body = pm.response.json(); ${Object.entries(pairs)
    .map(([k, expr]) => `pm.collectionVariables.set("${k}", ${expr});`)
    .join(' ')} }`;

const ok = (code = 200) => [status(code), success];
const fails = (code, errCode) => [status(code), errorCode(errCode)];

// ---- request builder -------------------------------------------------------------
function request(name, method, urlPath, { token, body, form, tests = [], pre = [], description } = {}) {
  const [pathPart, queryPart] = urlPath.split('?');
  const item = {
    name,
    event: [],
    request: {
      method,
      header: [],
      url: {
        raw: `{{baseUrl}}${urlPath}`,
        host: ['{{baseUrl}}'],
        path: pathPart.split('/').filter(Boolean),
        ...(queryPart
          ? { query: queryPart.split('&').map((kv) => ({ key: kv.split('=')[0], value: kv.split('=')[1] ?? '' })) }
          : {}),
      },
      auth: token
        ? { type: 'bearer', bearer: [{ key: 'token', value: `{{${token}}}`, type: 'string' }] }
        : { type: 'noauth' },
      ...(description ? { description } : {}),
    },
  };
  if (body !== undefined) {
    item.request.header.push({ key: 'Content-Type', value: 'application/json' });
    item.request.body = { mode: 'raw', raw: JSON.stringify(body, null, 2), options: { raw: { language: 'json' } } };
  }
  if (form) item.request.body = { mode: 'formdata', formdata: form };
  if (pre.length) item.event.push({ listen: 'prerequest', script: { type: 'text/javascript', exec: pre } });
  if (tests.length) item.event.push({ listen: 'test', script: { type: 'text/javascript', exec: tests } });
  return item;
}

const folder = (name, description, item) => ({ name, description, item });
const fileField = (src) => ({ key: 'files', type: 'file', src });
const textField = (key, value) => ({ key, value, type: 'text' });

// ---- the collection ---------------------------------------------------------------
const items = [
  folder('0. Health', 'Public liveness + database check.', [
    request('Health check', 'GET', '/health', {
      pre: ['// New run id for every full run, so created emails/codes never collide', 'pm.collectionVariables.set("runId", Date.now().toString(36));'],
      tests: [...ok(), check('database is up', 'pm.expect(body.data.status).to.eql("ok"); pm.expect(body.data.database).to.eql("up");')],
    }),
  ]),

  folder('1. Auth', 'bcrypt password hashing + JWT access tokens + rotating refresh tokens.', [
    request('Login as admin', 'POST', '/auth/login', {
      body: { email: '{{adminEmail}}', password: '{{adminPassword}}' },
      tests: [
        ...ok(),
        check('role is admin and tokens are issued', 'pm.expect(body.data.user.role).to.eql("admin"); pm.expect(body.data.access_token).to.be.a("string"); pm.expect(body.data.token_type).to.eql("Bearer");'),
        check('password hash is never returned', 'pm.expect(body.data.user).to.not.have.property("password_hash");'),
        saveOn(200, { adminToken: 'body.data.access_token', adminRefreshToken: 'body.data.refresh_token' }),
      ],
    }),
    request('Register a student (public sign-up)', 'POST', '/auth/register', {
      body: { name: 'Asha Verma', email: 'asha.{{runId}}@demo.test', password: '{{demoPassword}}', roll_number: 'R-{{runId}}' },
      tests: [
        ...ok(201),
        check('self-registration always creates a student', 'pm.expect(body.data.user.role).to.eql("student");'),
        saveOn(201, {
          studentToken: 'body.data.access_token',
          studentRefreshToken: 'body.data.refresh_token',
          studentId: 'body.data.user.id',
          studentEmail: 'body.data.user.email',
        }),
      ],
    }),
    request('Register cannot assign a role (400)', 'POST', '/auth/register', {
      body: { name: 'Sneaky User', email: 'sneaky.{{runId}}@demo.test', password: '{{demoPassword}}', role: 'admin' },
      tests: [...fails(400, 'VALIDATION_ERROR'), check('points at the role field', 'pm.expect(body.error.details.map(d => d.path)).to.include("body.role");')],
    }),
    request('Login with wrong password (401)', 'POST', '/auth/login', {
      body: { email: '{{studentEmail}}', password: 'WrongPassword1' },
      tests: fails(401, 'INVALID_CREDENTIALS'),
    }),
    request('Get my profile', 'GET', '/auth/me', {
      token: 'studentToken',
      tests: [...ok(), check('returns the logged-in user', 'pm.expect(body.data.id).to.eql(pm.collectionVariables.get("studentId"));')],
    }),
    request('Update my profile', 'PATCH', '/auth/me', {
      token: 'studentToken',
      body: { name: 'Asha V. Verma' },
      tests: [...ok(), check('name updated', 'pm.expect(body.data.name).to.eql("Asha V. Verma");')],
    }),
    request('Refresh tokens (rotation)', 'POST', '/auth/refresh', {
      body: { refresh_token: '{{studentRefreshToken}}' },
      tests: [
        ...ok(),
        check('a NEW refresh token is issued', 'pm.expect(body.data.refresh_token).to.not.eql(pm.collectionVariables.get("studentRefreshToken"));'),
        saveOn(200, { studentToken: 'body.data.access_token', studentRefreshToken: 'body.data.refresh_token' }),
      ],
    }),
    request('Protected route without a token (401)', 'GET', '/auth/me', { tests: fails(401, 'UNAUTHENTICATED') }),
  ]),

  folder('2. Users (admin only)', 'Full CRUD on users. Only admins can create teachers/admins.', [
    request('Create a teacher', 'POST', '/users', {
      token: 'adminToken',
      body: { name: 'Ravi Kumar', email: 'ravi.{{runId}}@demo.test', password: '{{demoPassword}}', role: 'teacher' },
      tests: [...ok(201), check('role is teacher', 'pm.expect(body.data.role).to.eql("teacher");'), saveOn(201, { teacherId: 'body.data.id', teacherEmail: 'body.data.email' })],
    }),
    request('Create a second student', 'POST', '/users', {
      token: 'adminToken',
      body: { name: 'Meera Iyer', email: 'meera.{{runId}}@demo.test', password: '{{demoPassword}}', role: 'student', roll_number: 'R2-{{runId}}' },
      tests: [...ok(201), saveOn(201, { student2Id: 'body.data.id', student2Email: 'body.data.email' })],
    }),
    request('List users (filter, search, paginate)', 'GET', '/users?role=student&search={{runId}}&limit=10&sort=name&order=asc', {
      token: 'adminToken',
      tests: [
        ...ok(),
        check('only students are returned', 'pm.expect(body.data.every(u => u.role === "student")).to.be.true;'),
        check('pagination metadata is present', 'pm.expect(body.meta.pagination.total).to.be.at.least(2); pm.expect(body.meta.pagination.limit).to.eql(10);'),
      ],
    }),
    request('Get a user by id', 'GET', '/users/{{teacherId}}', {
      token: 'adminToken',
      tests: [...ok(), check('correct user', 'pm.expect(body.data.id).to.eql(pm.collectionVariables.get("teacherId"));')],
    }),
    request('Update a user', 'PATCH', '/users/{{student2Id}}', {
      token: 'adminToken',
      body: { name: 'Meera Iyer (CSE)' },
      tests: [...ok(), check('name updated', 'pm.expect(body.data.name).to.eql("Meera Iyer (CSE)");')],
    }),
    request('Students cannot manage users (403)', 'GET', '/users', { token: 'studentToken', tests: fails(403, 'INSUFFICIENT_ROLE') }),
    request('Create a temporary user', 'POST', '/users', {
      token: 'adminToken',
      body: { name: 'Temp User', email: 'temp.{{runId}}@demo.test', password: '{{demoPassword}}', role: 'student' },
      tests: [...ok(201), saveOn(201, { tempUserId: 'body.data.id' })],
    }),
    request('Delete a user', 'DELETE', '/users/{{tempUserId}}', { token: 'adminToken', tests: [status(204)] }),
    request('Login as the teacher', 'POST', '/auth/login', {
      body: { email: '{{teacherEmail}}', password: '{{demoPassword}}' },
      tests: [...ok(), saveOn(200, { teacherToken: 'body.data.access_token' })],
    }),
    request('Login as the second student', 'POST', '/auth/login', {
      body: { email: '{{student2Email}}', password: '{{demoPassword}}' },
      tests: [...ok(), saveOn(200, { student2Token: 'body.data.access_token' })],
    }),
  ]),

  folder('3. Courses & Roster', 'Course CRUD + enrolling students. Teachers manage only their own courses.', [
    request('Create a course (teacher)', 'POST', '/courses', {
      token: 'teacherToken',
      body: { code: 'CS-{{runId}}', title: 'Full Stack Development', description: 'CIA practical course' },
      tests: [
        ...ok(201),
        check('the teacher owns the course', 'pm.expect(body.data.teacher.id).to.eql(pm.collectionVariables.get("teacherId"));'),
        saveOn(201, { courseId: 'body.data.id', courseCode: 'body.data.code' }),
      ],
    }),
    request('Duplicate course code (409)', 'POST', '/courses', {
      token: 'teacherToken',
      body: { code: '{{courseCode}}', title: 'Same Code Again' },
      tests: fails(409, 'COURSE_CODE_EXISTS'),
    }),
    request('Students cannot create courses (403)', 'POST', '/courses', {
      token: 'studentToken',
      body: { code: 'NOPE-{{runId}}', title: 'Not Allowed' },
      tests: fails(403, 'INSUFFICIENT_ROLE'),
    }),
    request('Enroll students (by id and by email)', 'POST', '/courses/{{courseId}}/students', {
      token: 'teacherToken',
      body: { student_ids: ['{{studentId}}'], emails: ['{{student2Email}}'] },
      tests: [...ok(201), check('both students enrolled', 'pm.expect(body.data.enrolled.length).to.eql(2); pm.expect(body.data.not_found).to.eql([]);')],
    }),
    request('View the course roster', 'GET', '/courses/{{courseId}}/students', {
      token: 'teacherToken',
      tests: [...ok(), check('2 students on the roster', 'pm.expect(body.meta.pagination.total).to.eql(2);')],
    }),
    request('List my courses (student)', 'GET', '/courses', {
      token: 'studentToken',
      tests: [...ok(), check('the enrolled course is listed', 'pm.expect(body.data.map(c => c.id)).to.include(pm.collectionVariables.get("courseId"));')],
    }),
    request('Get a course (enrolled student)', 'GET', '/courses/{{courseId}}', {
      token: 'studentToken',
      tests: [...ok(), check('student count is 2', 'pm.expect(body.data.student_count).to.eql(2);')],
    }),
    request('Update a course (teacher)', 'PATCH', '/courses/{{courseId}}', {
      token: 'teacherToken',
      body: { description: 'Node.js, Express, React and Supabase' },
      tests: [...ok(), check('description updated', 'pm.expect(body.data.description).to.eql("Node.js, Express, React and Supabase");')],
    }),
    request('Create a temporary course', 'POST', '/courses', {
      token: 'teacherToken',
      body: { code: 'TMP-{{runId}}', title: 'Temporary Course' },
      tests: [...ok(201), saveOn(201, { tempCourseId: 'body.data.id' })],
    }),
    request('Delete an empty course', 'DELETE', '/courses/{{tempCourseId}}', { token: 'teacherToken', tests: [status(204)] }),
  ]),

  folder('4. Assignments', 'Assignment CRUD with a draft -> published -> closed lifecycle.', [
    request('Create an assignment (published)', 'POST', '/courses/{{courseId}}/assignments', {
      token: 'teacherToken',
      body: { title: 'REST API Project', description: 'Build CRUD endpoints with validation and JWT auth.', due_at: '{{dueAt}}', max_points: 100, allow_late: false, status: 'published' },
      tests: [...ok(201), check('published with 100 points', 'pm.expect(body.data.status).to.eql("published"); pm.expect(body.data.max_points).to.eql(100);'), saveOn(201, { assignmentId: 'body.data.id' })],
    }),
    request('Create a draft assignment', 'POST', '/courses/{{courseId}}/assignments', {
      token: 'teacherToken',
      body: { title: 'Draft: React Integration', due_at: '{{dueAt}}' },
      tests: [...ok(201), check('default status is draft', 'pm.expect(body.data.status).to.eql("draft");'), saveOn(201, { draftAssignmentId: 'body.data.id' })],
    }),
    request('A due date in the past is rejected (400)', 'POST', '/courses/{{courseId}}/assignments', {
      token: 'teacherToken',
      body: { title: 'Backdated Work', due_at: '{{pastDueAt}}' },
      tests: [...fails(400, 'VALIDATION_ERROR'), check('points at due_at', 'pm.expect(body.error.details.map(d => d.path)).to.include("body.due_at");')],
    }),
    request('List assignments (student)', 'GET', '/assignments', {
      token: 'studentToken',
      tests: [
        ...ok(),
        check('published assignment is visible', 'pm.expect(body.data.map(a => a.id)).to.include(pm.collectionVariables.get("assignmentId"));'),
        check('drafts are hidden from students', 'pm.expect(body.data.map(a => a.id)).to.not.include(pm.collectionVariables.get("draftAssignmentId"));'),
      ],
    }),
    request('Students cannot open drafts (404)', 'GET', '/assignments/{{draftAssignmentId}}', { token: 'studentToken', tests: fails(404, 'ASSIGNMENT_NOT_FOUND') }),
    request('Get an assignment (teacher)', 'GET', '/assignments/{{assignmentId}}', {
      token: 'teacherToken',
      tests: [...ok(), check('no submissions yet', 'pm.expect(body.data.submission_count).to.eql(0);')],
    }),
    request('Update an assignment', 'PATCH', '/assignments/{{assignmentId}}', {
      token: 'teacherToken',
      body: { allow_late: true },
      tests: [...ok(), check('late submissions now allowed', 'pm.expect(body.data.allow_late).to.eql(true);')],
    }),
    request('Delete an assignment (no submissions)', 'DELETE', '/assignments/{{draftAssignmentId}}', { token: 'teacherToken', tests: [status(204)] }),
  ]),

  folder('5. Submissions', 'Students submit text, links and files (multipart). Ownership and deadlines are enforced.', [
    request('Submit work with a file (student)', 'POST', '/assignments/{{assignmentId}}/submissions', {
      token: 'studentToken',
      form: [
        textField('content_text', 'My REST API is complete. Report attached.'),
        textField('link_url', 'https://github.com/example/rest-api'),
        fileField('fixtures/answer.pdf'),
      ],
      tests: [
        ...ok(201),
        check('file stored and status is submitted', 'pm.expect(body.data.files.length).to.eql(1); pm.expect(body.data.status).to.eql("submitted"); pm.expect(body.data.is_late).to.eql(false);'),
        saveOn(201, { submissionId: 'body.data.id', fileId: 'body.data.files[0].id' }),
      ],
    }),
    request('A second submission is blocked (409)', 'POST', '/assignments/{{assignmentId}}/submissions', {
      token: 'studentToken',
      body: { content_text: 'Trying again' },
      tests: fails(409, 'ALREADY_SUBMITTED'),
    }),
    request('Teachers cannot submit (403)', 'POST', '/assignments/{{assignmentId}}/submissions', {
      token: 'teacherToken',
      body: { content_text: 'Not a student' },
      tests: fails(403, 'INSUFFICIENT_ROLE'),
    }),
    request('Submit work as JSON (second student)', 'POST', '/assignments/{{assignmentId}}/submissions', {
      token: 'student2Token',
      body: { content_text: 'My answer as plain text', link_url: 'https://example.com/my-answer' },
      tests: [...ok(201), saveOn(201, { submission2Id: 'body.data.id' })],
    }),
    request('Update my submission', 'PATCH', '/submissions/{{submissionId}}', {
      token: 'studentToken',
      body: { content_text: 'Updated: added error handling and tests.' },
      tests: [...ok(), check('text updated', 'pm.expect(body.data.content_text).to.eql("Updated: added error handling and tests.");')],
    }),
    request('Add a file to my submission', 'POST', '/submissions/{{submissionId}}/files', {
      token: 'studentToken',
      form: [fileField('fixtures/notes.txt')],
      tests: [...ok(201), check('now has 2 files', 'pm.expect(body.data.files.length).to.eql(2);'), saveOn(201, { fileId2: 'body.data.files[1].id' })],
    }),
    request('Download a submitted file (teacher)', 'GET', '/submissions/{{submissionId}}/files/{{fileId}}', {
      token: 'teacherToken',
      tests: [
        status(200),
        'pm.test("sent as a downloadable PDF", function () { pm.expect(pm.response.headers.get("Content-Type")).to.include("application/pdf"); pm.expect(pm.response.headers.get("Content-Disposition")).to.include("attachment"); });',
      ],
    }),
    request('Remove a file from my submission', 'DELETE', '/submissions/{{submissionId}}/files/{{fileId2}}', { token: 'studentToken', tests: [status(204)] }),
    request("Students cannot view others' work (403)", 'GET', '/submissions/{{submissionId}}', { token: 'student2Token', tests: fails(403, 'NOT_SUBMISSION_OWNER') }),
    request('List submissions for an assignment (teacher)', 'GET', '/submissions?assignment_id={{assignmentId}}', {
      token: 'teacherToken',
      tests: [...ok(), check('both submissions are listed', 'pm.expect(body.meta.pagination.total).to.eql(2);')],
    }),
    request('View my submission (student)', 'GET', '/submissions/{{submissionId}}', {
      token: 'studentToken',
      tests: [...ok(), check('one file left', 'pm.expect(body.data.files.length).to.eql(1);')],
    }),
    request('Withdraw my submission (second student)', 'DELETE', '/submissions/{{submission2Id}}', { token: 'student2Token', tests: [status(204)] }),
  ]),

  folder('6. Grading & Reports', 'Teachers grade; everyone gets a role-aware gradebook and dashboard.', [
    request('Grade a submission (teacher)', 'PATCH', '/submissions/{{submissionId}}/grade', {
      token: 'teacherToken',
      body: { grade: 92.5, feedback: 'Excellent work: clean structure and thorough validation.' },
      tests: [...ok(), check('graded', 'pm.expect(body.data.status).to.eql("graded"); pm.expect(body.data.grade).to.eql(92.5);')],
    }),
    request('A grade above max points is rejected (400)', 'PATCH', '/submissions/{{submissionId}}/grade', {
      token: 'teacherToken',
      body: { grade: 150 },
      tests: fails(400, 'VALIDATION_ERROR'),
    }),
    request('Graded work is locked for the student (409)', 'PATCH', '/submissions/{{submissionId}}', {
      token: 'studentToken',
      body: { content_text: 'A late change' },
      tests: fails(409, 'SUBMISSION_GRADED'),
    }),
    request('Assignment statistics (teacher)', 'GET', '/assignments/{{assignmentId}}/stats', {
      token: 'teacherToken',
      tests: [...ok(), check('numbers add up', 'pm.expect(body.data.enrolled).to.eql(2); pm.expect(body.data.graded).to.eql(1); pm.expect(body.data.missing).to.eql(1);')],
    }),
    request('Course gradebook (teacher)', 'GET', '/courses/{{courseId}}/gradebook', {
      token: 'teacherToken',
      tests: [...ok(), check('one row per enrolled student', 'pm.expect(body.data.students.length).to.eql(2);')],
    }),
    request('My grades (student gradebook)', 'GET', '/courses/{{courseId}}/gradebook', {
      token: 'studentToken',
      tests: [...ok(), check('only my own row, 92.5%', 'pm.expect(body.data.students.length).to.eql(1); pm.expect(body.data.students[0].summary.percentage).to.eql(92.5);')],
    }),
    request('Dashboard (admin)', 'GET', '/dashboard', { token: 'adminToken', tests: [...ok(), check('admin view', 'pm.expect(body.data.role).to.eql("admin");')] }),
    request('Dashboard (teacher)', 'GET', '/dashboard', { token: 'teacherToken', tests: [...ok(), check('teacher view', 'pm.expect(body.data.role).to.eql("teacher");')] }),
    request('Dashboard (student)', 'GET', '/dashboard', {
      token: 'studentToken',
      tests: [...ok(), check('student view with average', 'pm.expect(body.data.role).to.eql("student"); pm.expect(body.data.average_percentage).to.eql(92.5);')],
    }),
  ]),

  folder('7. Business rules & account', 'Integrity rules, password change and logout.', [
    request('A course with assignments cannot be deleted (409)', 'DELETE', '/courses/{{courseId}}', { token: 'teacherToken', tests: fails(409, 'HAS_DEPENDENCIES') }),
    request('Remove a student from the course', 'DELETE', '/courses/{{courseId}}/students/{{student2Id}}', { token: 'teacherToken', tests: [status(204)] }),
    request('Change my password', 'PATCH', '/auth/password', {
      token: 'studentToken',
      body: { current_password: '{{demoPassword}}', new_password: 'N3wPassw0rd!demo' },
      tests: [...ok(), saveOn(200, { studentToken: 'body.data.access_token', studentRefreshToken: 'body.data.refresh_token' })],
    }),
    request('Log out', 'POST', '/auth/logout', { body: { refresh_token: '{{studentRefreshToken}}' }, tests: [status(204)] }),
    request('Refresh after logout fails (401)', 'POST', '/auth/refresh', { body: { refresh_token: '{{studentRefreshToken}}' }, tests: [status(401)] }),
  ]),
];

const RUNTIME_VARS = [
  'runId', 'dueAt', 'pastDueAt', 'adminToken', 'adminRefreshToken', 'teacherToken', 'teacherId', 'teacherEmail',
  'studentToken', 'studentRefreshToken', 'studentId', 'studentEmail', 'student2Token', 'student2Id', 'student2Email',
  'tempUserId', 'courseId', 'courseCode', 'tempCourseId', 'assignmentId', 'draftAssignmentId', 'submissionId',
  'submission2Id', 'fileId', 'fileId2',
];

const collection = {
  info: {
    name: 'Assignment Submission System API',
    description:
      'All 38 endpoints of the Assignment Submission System backend (Express 5 + Supabase Postgres).\n\n' +
      'Run the whole collection top-to-bottom with the Collection Runner. It logs in as the admin from the environment, ' +
      'creates a teacher, students, a course, assignments and submissions, and asserts every response.\n\n' +
      'File uploads use postman/fixtures — set Postman Settings > General > Working directory to the postman folder, ' +
      'or re-select the files in the two upload requests.',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  event: [
    {
      listen: 'prerequest',
      script: {
        type: 'text/javascript',
        exec: [
          'if (!pm.collectionVariables.get("runId")) pm.collectionVariables.set("runId", Date.now().toString(36));',
          'pm.collectionVariables.set("dueAt", new Date(Date.now() + 7 * 86400000).toISOString());',
          'pm.collectionVariables.set("pastDueAt", new Date(Date.now() - 86400000).toISOString());',
        ],
      },
    },
  ],
  variable: [
    { key: 'demoPassword', value: 'Passw0rd!demo', type: 'string' },
    ...RUNTIME_VARS.map((key) => ({ key, value: '', type: 'string' })),
  ],
  item: items,
};

const environment = {
  name: 'Assignment API - Local',
  values: [
    { key: 'baseUrl', value: 'http://localhost:4000/api/v1', type: 'default', enabled: true },
    { key: 'adminEmail', value: DEMO_ACCOUNTS.admin.email, type: 'default', enabled: true },
    { key: 'adminPassword', value: DEMO_ACCOUNTS.admin.password, type: 'secret', enabled: true },
  ],
  _postman_variable_scope: 'environment',
};

// The live API on Vercel. The admin password is deliberately left empty: never commit it.
const production = {
  name: 'Assignment API - Production (Vercel)',
  values: [
    { key: 'baseUrl', value: 'https://assignment-portal-api.vercel.app/api/v1', type: 'default', enabled: true },
    { key: 'adminEmail', value: 'admin@assignment-portal.app', type: 'default', enabled: true },
    { key: 'adminPassword', value: '', type: 'secret', enabled: true },
  ],
  _postman_variable_scope: 'environment',
};

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(COLLECTION_FILE, `${JSON.stringify(collection, null, 2)}\n`);
fs.writeFileSync(ENVIRONMENT_FILE, `${JSON.stringify(environment, null, 2)}\n`);
fs.writeFileSync(PRODUCTION_ENVIRONMENT_FILE, `${JSON.stringify(production, null, 2)}\n`);

const count = items.reduce((n, f) => n + f.item.length, 0);
console.log(`✔ Wrote ${path.relative(ROOT, COLLECTION_FILE)} (${items.length} folders, ${count} requests)`);
console.log(`✔ Wrote ${path.relative(ROOT, ENVIRONMENT_FILE)}`);
console.log(`✔ Wrote ${path.relative(ROOT, PRODUCTION_ENVIRONMENT_FILE)}`);
