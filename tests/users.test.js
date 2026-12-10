import { after, before, beforeEach, describe, it } from 'node:test';
import { expect } from 'expect';
import { setupTestApp } from './helpers/app.js';
import { PASSWORD, bearer, expectError, expectOk, expectValidation, makeUser, randomId } from './helpers/factories.js';

let ctx;
let admin;
let teacher;
let student;

before(async () => {
  ctx = await setupTestApp();
});
after(() => ctx.teardown());
beforeEach(async () => {
  await ctx.reset();
  admin = await makeUser({ role: 'admin', name: 'Root Admin' });
  teacher = await makeUser({ role: 'teacher', name: 'Tara Teacher' });
  student = await makeUser({ role: 'student', name: 'Sam Student', roll_number: 'S-001' });
});

const newUser = (over = {}) => ({
  name: 'Neha Kapoor',
  email: 'neha@school.edu',
  password: PASSWORD,
  role: 'teacher',
  ...over,
});

describe('POST /api/v1/users', () => {
  it('lets an admin create a user with any role', async () => {
    for (const role of ['teacher', 'student', 'admin']) {
      const res = await ctx.api.post('/api/v1/users').set(bearer(admin)).send(newUser({ role, email: `${role}.new@school.edu` }));
      const body = expectOk(res, 201);
      expect(body.data).toMatchObject({ role, email: `${role}.new@school.edu`, is_active: true });
      expect(body.data.password_hash).toBeUndefined();
    }
  });

  it('created users can log in with the given password', async () => {
    await ctx.api.post('/api/v1/users').set(bearer(admin)).send(newUser());
    const login = await ctx.api.post('/api/v1/auth/login').send({ email: 'neha@school.edu', password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.data.user.role).toBe('teacher');
  });

  it('can create an inactive user', async () => {
    const res = await ctx.api.post('/api/v1/users').set(bearer(admin)).send(newUser({ is_active: false }));
    expect(res.body.data.is_active).toBe(false);
  });

  it('403 for teacher and student', async () => {
    for (const actor of [teacher, student]) {
      expectError(await ctx.api.post('/api/v1/users').set(bearer(actor)).send(newUser()), 403, 'INSUFFICIENT_ROLE');
    }
  });

  it('401 without a token', async () => {
    expectError(await ctx.api.post('/api/v1/users').send(newUser()), 401, 'UNAUTHENTICATED');
  });

  it('validates the body (role, email, password, unknown fields)', async () => {
    const res = await ctx.api
      .post('/api/v1/users')
      .set(bearer(admin))
      .send({ name: 'X', email: 'bad', password: '123', role: 'superuser', hacker: true });
    expectValidation(res, 'body.name', 'body.email', 'body.password', 'body.role', 'body.hacker');
  });

  it('409 EMAIL_TAKEN for a duplicate email', async () => {
    const res = await ctx.api.post('/api/v1/users').set(bearer(admin)).send(newUser({ email: teacher.email.toUpperCase() }));
    expectError(res, 409, 'EMAIL_TAKEN');
  });
});

describe('GET /api/v1/users', () => {
  it('lists users with pagination metadata', async () => {
    const res = await ctx.api.get('/api/v1/users?limit=2&page=1').set(bearer(admin));
    const body = expectOk(res);
    expect(body.data).toHaveLength(2);
    expect(body.meta.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
    const page2 = await ctx.api.get('/api/v1/users?limit=2&page=2').set(bearer(admin));
    expect(page2.body.data).toHaveLength(1);
    const ids = [...body.data, ...page2.body.data].map((u) => u.id);
    expect(new Set(ids).size).toBe(3);
  });

  it('never exposes password hashes', async () => {
    const res = await ctx.api.get('/api/v1/users').set(bearer(admin));
    for (const u of res.body.data) expect(u.password_hash).toBeUndefined();
  });

  it('filters by role and active flag', async () => {
    await makeUser({ role: 'student', is_active: false });
    const students = await ctx.api.get('/api/v1/users?role=student').set(bearer(admin));
    expect(students.body.data.every((u) => u.role === 'student')).toBe(true);
    expect(students.body.meta.pagination.total).toBe(2);

    const inactive = await ctx.api.get('/api/v1/users?is_active=false').set(bearer(admin));
    expect(inactive.body.data).toHaveLength(1);
    expect(inactive.body.data[0].is_active).toBe(false);
  });

  it('searches by name, email or roll number (case-insensitive, wildcard-safe)', async () => {
    const byName = await ctx.api.get('/api/v1/users?search=tara').set(bearer(admin));
    expect(byName.body.data.map((u) => u.id)).toEqual([teacher.id]);
    const byRoll = await ctx.api.get('/api/v1/users?search=s-001').set(bearer(admin));
    expect(byRoll.body.data.map((u) => u.id)).toEqual([student.id]);
    const wildcard = await ctx.api.get('/api/v1/users?search=%25').set(bearer(admin));
    expect(wildcard.body.data).toHaveLength(0);
  });

  it('sorts by a whitelisted column', async () => {
    const res = await ctx.api.get('/api/v1/users?sort=name&order=asc').set(bearer(admin));
    expect(res.body.data.map((u) => u.name)).toEqual(['Root Admin', 'Sam Student', 'Tara Teacher']);
  });

  it('rejects invalid query parameters', async () => {
    expectValidation(await ctx.api.get('/api/v1/users?limit=500').set(bearer(admin)), 'query.limit');
    expectValidation(await ctx.api.get('/api/v1/users?page=0').set(bearer(admin)), 'query.page');
    expectValidation(await ctx.api.get('/api/v1/users?role=ceo').set(bearer(admin)), 'query.role');
    expectValidation(await ctx.api.get('/api/v1/users?sort=password_hash').set(bearer(admin)), 'query.sort');
    expectValidation(await ctx.api.get('/api/v1/users?is_active=maybe').set(bearer(admin)), 'query.is_active');
  });

  it('403 for non-admins, 401 without a token', async () => {
    expectError(await ctx.api.get('/api/v1/users').set(bearer(teacher)), 403, 'INSUFFICIENT_ROLE');
    expectError(await ctx.api.get('/api/v1/users').set(bearer(student)), 403, 'INSUFFICIENT_ROLE');
    expectError(await ctx.api.get('/api/v1/users'), 401, 'UNAUTHENTICATED');
  });
});

describe('GET /api/v1/users/:id', () => {
  it('returns a single user', async () => {
    const res = await ctx.api.get(`/api/v1/users/${student.id}`).set(bearer(admin));
    expect(expectOk(res).data).toMatchObject({ id: student.id, roll_number: 'S-001', role: 'student' });
  });

  it('404 USER_NOT_FOUND for an unknown id', async () => {
    expectError(await ctx.api.get(`/api/v1/users/${randomId()}`).set(bearer(admin)), 404, 'USER_NOT_FOUND');
  });

  it('400 for a malformed id', async () => {
    expectValidation(await ctx.api.get('/api/v1/users/not-a-uuid').set(bearer(admin)), 'params.id');
  });

  it('403 for non-admins (even for their own id)', async () => {
    expectError(await ctx.api.get(`/api/v1/users/${student.id}`).set(bearer(student)), 403, 'INSUFFICIENT_ROLE');
  });
});

describe('PATCH /api/v1/users/:id', () => {
  it('updates profile fields and role', async () => {
    const res = await ctx.api
      .patch(`/api/v1/users/${student.id}`)
      .set(bearer(admin))
      .send({ name: 'Samuel Student', email: 'samuel@school.edu', role: 'teacher', roll_number: null });
    expect(expectOk(res).data).toMatchObject({ name: 'Samuel Student', email: 'samuel@school.edu', role: 'teacher', roll_number: null });
  });

  it('a role change takes effect immediately for existing tokens', async () => {
    await ctx.api.patch(`/api/v1/users/${student.id}`).set(bearer(admin)).send({ role: 'admin' });
    const res = await ctx.api.get('/api/v1/users').set(bearer(student));
    expect(res.status).toBe(200);
  });

  it('resetting a password revokes the user’s refresh tokens', async () => {
    const login = await ctx.api.post('/api/v1/auth/login').send({ email: student.email, password: PASSWORD });
    await ctx.api.patch(`/api/v1/users/${student.id}`).set(bearer(admin)).send({ password: 'Changed123' });
    expect((await ctx.api.post('/api/v1/auth/refresh').send({ refresh_token: login.body.data.refresh_token })).status).toBe(401);
    expect((await ctx.api.post('/api/v1/auth/login').send({ email: student.email, password: 'Changed123' })).status).toBe(200);
  });

  it('deactivating a user blocks their existing access token and login', async () => {
    await ctx.api.patch(`/api/v1/users/${student.id}`).set(bearer(admin)).send({ is_active: false });
    expectError(await ctx.api.get('/api/v1/auth/me').set(bearer(student)), 403, 'ACCOUNT_DISABLED');
    expectError(await ctx.api.post('/api/v1/auth/login').send({ email: student.email, password: PASSWORD }), 403, 'ACCOUNT_DISABLED');
  });

  it('an admin cannot demote or deactivate themselves', async () => {
    expectError(await ctx.api.patch(`/api/v1/users/${admin.id}`).set(bearer(admin)).send({ role: 'student' }), 409, 'CANNOT_MODIFY_SELF');
    expectError(await ctx.api.patch(`/api/v1/users/${admin.id}`).set(bearer(admin)).send({ is_active: false }), 409, 'CANNOT_MODIFY_SELF');
    // but can still edit their own name
    expect((await ctx.api.patch(`/api/v1/users/${admin.id}`).set(bearer(admin)).send({ name: 'Root Admin 2' })).status).toBe(200);
  });

  it('blocks a role change while the user owns related records (409 HAS_DEPENDENCIES)', async () => {
    await ctx.db.query("INSERT INTO courses (code, title, teacher_id) VALUES ('CS101', 'Intro to CS', $1)", [teacher.id]);
    const res = await ctx.api.patch(`/api/v1/users/${teacher.id}`).set(bearer(admin)).send({ role: 'student' });
    const error = expectError(res, 409, 'HAS_DEPENDENCIES');
    expect(error.details.dependencies.courses).toBe(1);
  });

  it('validates the body and rejects an empty update', async () => {
    expectValidation(await ctx.api.patch(`/api/v1/users/${student.id}`).set(bearer(admin)).send({}));
    expectValidation(
      await ctx.api.patch(`/api/v1/users/${student.id}`).set(bearer(admin)).send({ role: 'god', password: 'weak', password_hash: 'x' }),
      'body.role',
      'body.password',
      'body.password_hash',
    );
  });

  it('409 EMAIL_TAKEN when the new email belongs to another user', async () => {
    expectError(await ctx.api.patch(`/api/v1/users/${student.id}`).set(bearer(admin)).send({ email: teacher.email }), 409, 'EMAIL_TAKEN');
  });

  it('404 for an unknown user, 403 for non-admins', async () => {
    expectError(await ctx.api.patch(`/api/v1/users/${randomId()}`).set(bearer(admin)).send({ name: 'Nobody Here' }), 404, 'USER_NOT_FOUND');
    expectError(await ctx.api.patch(`/api/v1/users/${student.id}`).set(bearer(teacher)).send({ name: 'Hacked Name' }), 403, 'INSUFFICIENT_ROLE');
  });
});

describe('DELETE /api/v1/users/:id', () => {
  it('deletes a user without related records (204)', async () => {
    const res = await ctx.api.delete(`/api/v1/users/${student.id}`).set(bearer(admin));
    expect(res.status).toBe(204);
    expectError(await ctx.api.get(`/api/v1/users/${student.id}`).set(bearer(admin)), 404, 'USER_NOT_FOUND');
  });

  it('refuses to delete a user with related records and suggests deactivation', async () => {
    await ctx.db.query("INSERT INTO courses (code, title, teacher_id) VALUES ('CS102', 'Data Structures', $1)", [teacher.id]);
    const error = expectError(await ctx.api.delete(`/api/v1/users/${teacher.id}`).set(bearer(admin)), 409, 'HAS_DEPENDENCIES');
    expect(error.message).toMatch(/deactivate/i);
  });

  it('an admin cannot delete their own account', async () => {
    expectError(await ctx.api.delete(`/api/v1/users/${admin.id}`).set(bearer(admin)), 409, 'CANNOT_MODIFY_SELF');
  });

  it('404 for an unknown user, 400 for a malformed id, 403 for non-admins', async () => {
    expectError(await ctx.api.delete(`/api/v1/users/${randomId()}`).set(bearer(admin)), 404, 'USER_NOT_FOUND');
    expectValidation(await ctx.api.delete('/api/v1/users/123').set(bearer(admin)), 'params.id');
    expectError(await ctx.api.delete(`/api/v1/users/${student.id}`).set(bearer(teacher)), 403, 'INSUFFICIENT_ROLE');
  });
});
