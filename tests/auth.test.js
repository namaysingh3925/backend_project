import { after, before, beforeEach, describe, it } from 'node:test';
import { expect } from 'expect';
import jwt from 'jsonwebtoken';
import { config } from '../src/config/env.js';
import { setupTestApp } from './helpers/app.js';
import { PASSWORD, bearer, expectError, expectOk, expectValidation, makeUser, randomId } from './helpers/factories.js';

let ctx;
before(async () => {
  ctx = await setupTestApp();
});
after(() => ctx.teardown());
beforeEach(() => ctx.reset());

const register = (body) => ctx.api.post('/api/v1/auth/register').send(body);
const validBody = (over = {}) => ({
  name: 'Asha Verma',
  email: 'asha@example.com',
  password: PASSWORD,
  ...over,
});

describe('POST /api/v1/auth/register', () => {
  it('creates a STUDENT account and returns user + tokens', async () => {
    const res = await register(validBody({ roll_number: '2102508479' }));
    const body = expectOk(res, 201);
    expect(body.data.user).toMatchObject({
      name: 'Asha Verma',
      email: 'asha@example.com',
      role: 'student',
      roll_number: '2102508479',
      is_active: true,
    });
    expect(body.data.user.password_hash).toBeUndefined();
    expect(body.data.access_token).toBeTruthy();
    expect(body.data.refresh_token).toBeTruthy();
    expect(body.data.token_type).toBe('Bearer');
    expect(body.data.expires_in).toBe(900);
  });

  it('stores a bcrypt hash, never the plain password', async () => {
    await register(validBody());
    const { rows } = await ctx.db.query('SELECT password_hash FROM users');
    expect(rows[0].password_hash).toMatch(/^\$2[aby]\$/);
    expect(rows[0].password_hash).not.toContain(PASSWORD);
  });

  it('issues an access token that works on protected routes', async () => {
    const { body } = await register(validBody());
    const me = await ctx.api.get('/api/v1/auth/me').set('Authorization', `Bearer ${body.data.access_token}`);
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe('asha@example.com');
  });

  it('normalises the email (trim + lowercase)', async () => {
    const res = await register(validBody({ email: '  Asha@Example.COM ' }));
    expect(res.body.data.user.email).toBe('asha@example.com');
  });

  it('cannot be used to self-assign a privileged role (mass-assignment guard)', async () => {
    const res = await register(validBody({ role: 'admin' }));
    expectValidation(res, 'body.role');
    const { rows } = await ctx.db.query('SELECT 1 FROM users');
    expect(rows).toHaveLength(0);
  });

  it('rejects unknown fields such as is_active', async () => {
    expectValidation(await register(validBody({ is_active: false })), 'body.is_active');
  });

  it('rejects a duplicate email regardless of case with 409 EMAIL_TAKEN', async () => {
    await register(validBody());
    const res = await register(validBody({ email: 'ASHA@example.com', name: 'Someone Else' }));
    expectError(res, 409, 'EMAIL_TAKEN');
  });

  it('rejects a duplicate roll number with 409 ROLL_NUMBER_TAKEN', async () => {
    await register(validBody({ roll_number: 'R-100' }));
    const res = await register(validBody({ email: 'other@example.com', roll_number: 'r-100' }));
    expectError(res, 409, 'ROLL_NUMBER_TAKEN');
  });

  it('validates required fields', async () => {
    expectValidation(await register({}), 'body.name', 'body.email', 'body.password');
  });

  for (const [label, password] of [
    ['too short', 'Ab1'],
    ['no digit', 'abcdefghij'],
    ['no letter', '1234567890'],
    ['longer than 72 chars', `A1${'x'.repeat(80)}`],
  ]) {
    it(`rejects a weak password (${label})`, async () => {
      expectValidation(await register(validBody({ password })), 'body.password');
    });
  }

  it('rejects an invalid email and a too-short name', async () => {
    expectValidation(await register(validBody({ email: 'not-an-email', name: 'A' })), 'body.email', 'body.name');
  });

  it('rejects an invalid roll number', async () => {
    expectValidation(await register(validBody({ roll_number: 'bad roll!' })), 'body.roll_number');
  });
});

describe('POST /api/v1/auth/login', () => {
  it('logs in with valid credentials and records last_login_at', async () => {
    const user = await makeUser({ role: 'teacher' });
    const res = await ctx.api.post('/api/v1/auth/login').send({ email: user.email, password: PASSWORD });
    const body = expectOk(res);
    expect(body.data.user).toMatchObject({ id: user.id, role: 'teacher' });
    expect(body.data.user.last_login_at).toBeTruthy();
    expect(body.data.access_token).toBeTruthy();
    expect(body.data.refresh_token).toBeTruthy();
    expect(body.data.user.password_hash).toBeUndefined();
  });

  it('is case-insensitive on email', async () => {
    const user = await makeUser();
    const res = await ctx.api.post('/api/v1/auth/login').send({ email: user.email.toUpperCase(), password: PASSWORD });
    expect(res.status).toBe(200);
  });

  it('returns the same generic 401 for a wrong password and an unknown email', async () => {
    const user = await makeUser();
    const wrongPassword = await ctx.api.post('/api/v1/auth/login').send({ email: user.email, password: 'Wrong123pass' });
    const unknownEmail = await ctx.api.post('/api/v1/auth/login').send({ email: 'nobody@test.dev', password: 'Wrong123pass' });
    const a = expectError(wrongPassword, 401, 'INVALID_CREDENTIALS');
    const b = expectError(unknownEmail, 401, 'INVALID_CREDENTIALS');
    expect(a.message).toBe(b.message);
  });

  it('blocks deactivated accounts with 403 ACCOUNT_DISABLED', async () => {
    const user = await makeUser({ is_active: false });
    const res = await ctx.api.post('/api/v1/auth/login').send({ email: user.email, password: PASSWORD });
    expectError(res, 403, 'ACCOUNT_DISABLED');
  });

  it('validates the body', async () => {
    expectValidation(await ctx.api.post('/api/v1/auth/login').send({}), 'body.email', 'body.password');
    expectValidation(await ctx.api.post('/api/v1/auth/login').send({ email: 'bad', password: 'x' }), 'body.email');
  });
});

describe('POST /api/v1/auth/refresh', () => {
  async function loginTokens() {
    const user = await makeUser();
    const res = await ctx.api.post('/api/v1/auth/login').send({ email: user.email, password: PASSWORD });
    return { user, ...res.body.data };
  }

  it('rotates the refresh token and returns a working access token', async () => {
    const first = await loginTokens();
    const res = await ctx.api.post('/api/v1/auth/refresh').send({ refresh_token: first.refresh_token });
    const body = expectOk(res);
    expect(body.data.refresh_token).not.toBe(first.refresh_token);
    const me = await ctx.api.get('/api/v1/auth/me').set('Authorization', `Bearer ${body.data.access_token}`);
    expect(me.status).toBe(200);
  });

  it('detects reuse of a rotated token and revokes every session of that user', async () => {
    const first = await loginTokens();
    const rotated = await ctx.api.post('/api/v1/auth/refresh').send({ refresh_token: first.refresh_token });
    const replay = await ctx.api.post('/api/v1/auth/refresh').send({ refresh_token: first.refresh_token });
    expectError(replay, 401, 'REFRESH_TOKEN_REUSED');
    // the legitimately rotated token was revoked too
    const afterReplay = await ctx.api.post('/api/v1/auth/refresh').send({ refresh_token: rotated.body.data.refresh_token });
    expectError(afterReplay, 401, 'REFRESH_TOKEN_REUSED');
  });

  it('rejects an unknown refresh token', async () => {
    const res = await ctx.api.post('/api/v1/auth/refresh').send({ refresh_token: 'x'.repeat(64) });
    expectError(res, 401, 'INVALID_REFRESH_TOKEN');
  });

  it('rejects an expired refresh token', async () => {
    const first = await loginTokens();
    await ctx.db.query("UPDATE refresh_tokens SET expires_at = now() - interval '1 minute'");
    const res = await ctx.api.post('/api/v1/auth/refresh').send({ refresh_token: first.refresh_token });
    expectError(res, 401, 'REFRESH_TOKEN_EXPIRED');
  });

  it('refuses to refresh for a deactivated account', async () => {
    const first = await loginTokens();
    await ctx.db.query('UPDATE users SET is_active = false WHERE id = $1', [first.user.id]);
    const res = await ctx.api.post('/api/v1/auth/refresh').send({ refresh_token: first.refresh_token });
    expectError(res, 403, 'ACCOUNT_DISABLED');
  });

  it('validates the body', async () => {
    expectValidation(await ctx.api.post('/api/v1/auth/refresh').send({}), 'body.refresh_token');
  });

  it('stores only a hash of the refresh token', async () => {
    const first = await loginTokens();
    const { rows } = await ctx.db.query('SELECT token_hash FROM refresh_tokens');
    expect(rows.map((r) => r.token_hash)).not.toContain(first.refresh_token);
    expect(rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('POST /api/v1/auth/logout', () => {
  it('revokes the refresh token (204) so it can no longer be used', async () => {
    const user = await makeUser();
    const login = await ctx.api.post('/api/v1/auth/login').send({ email: user.email, password: PASSWORD });
    const { refresh_token } = login.body.data;

    const out = await ctx.api.post('/api/v1/auth/logout').send({ refresh_token });
    expect(out.status).toBe(204);

    const refresh = await ctx.api.post('/api/v1/auth/refresh').send({ refresh_token });
    expect(refresh.status).toBe(401);
  });

  it('is idempotent and does not reveal whether a token existed', async () => {
    const res = await ctx.api.post('/api/v1/auth/logout').send({ refresh_token: 'y'.repeat(64) });
    expect(res.status).toBe(204);
  });

  it('validates the body', async () => {
    expectValidation(await ctx.api.post('/api/v1/auth/logout').send({}), 'body.refresh_token');
  });
});

describe('GET /api/v1/auth/me', () => {
  it('returns the current user for each role', async () => {
    for (const role of ['admin', 'teacher', 'student']) {
      const user = await makeUser({ role });
      const res = await ctx.api.get('/api/v1/auth/me').set(bearer(user));
      const body = expectOk(res);
      expect(body.data).toMatchObject({ id: user.id, email: user.email, role });
      expect(body.data.password_hash).toBeUndefined();
    }
  });

  it('401 UNAUTHENTICATED without a token', async () => {
    expectError(await ctx.api.get('/api/v1/auth/me'), 401, 'UNAUTHENTICATED');
  });

  it('401 for a malformed Authorization header', async () => {
    expectError(await ctx.api.get('/api/v1/auth/me').set('Authorization', 'Token abc'), 401, 'UNAUTHENTICATED');
    expectError(await ctx.api.get('/api/v1/auth/me').set('Authorization', 'Bearer'), 401, 'UNAUTHENTICATED');
  });

  it('401 INVALID_TOKEN for garbage or wrongly-signed tokens', async () => {
    expectError(await ctx.api.get('/api/v1/auth/me').set('Authorization', 'Bearer not.a.jwt'), 401, 'INVALID_TOKEN');
    const user = await makeUser();
    const forged = jwt.sign({ role: 'admin' }, 'a-different-secret-a-different-secret!!', { subject: user.id, issuer: config.jwt.issuer });
    expectError(await ctx.api.get('/api/v1/auth/me').set('Authorization', `Bearer ${forged}`), 401, 'INVALID_TOKEN');
  });

  it('401 TOKEN_EXPIRED for an expired token', async () => {
    const user = await makeUser();
    const expired = jwt.sign({ role: user.role }, config.jwt.secret, { subject: user.id, issuer: config.jwt.issuer, expiresIn: -10 });
    expectError(await ctx.api.get('/api/v1/auth/me').set('Authorization', `Bearer ${expired}`), 401, 'TOKEN_EXPIRED');
  });

  it('401 when the account behind a valid token no longer exists', async () => {
    const user = await makeUser();
    await ctx.db.query('DELETE FROM users WHERE id = $1', [user.id]);
    expectError(await ctx.api.get('/api/v1/auth/me').set(bearer(user)), 401, 'INVALID_TOKEN');
  });

  it('403 ACCOUNT_DISABLED when the account is deactivated after the token was issued', async () => {
    const user = await makeUser();
    await ctx.db.query('UPDATE users SET is_active = false WHERE id = $1', [user.id]);
    expectError(await ctx.api.get('/api/v1/auth/me').set(bearer(user)), 403, 'ACCOUNT_DISABLED');
  });

  it('uses the role stored in the database, not the one inside the token', async () => {
    const user = await makeUser({ role: 'student' });
    const tokenClaimingAdmin = jwt.sign({ role: 'admin' }, config.jwt.secret, { subject: user.id, issuer: config.jwt.issuer, expiresIn: 60 });
    const res = await ctx.api.get('/api/v1/auth/me').set('Authorization', `Bearer ${tokenClaimingAdmin}`);
    expect(res.body.data.role).toBe('student');
    const adminRoute = await ctx.api.get('/api/v1/users').set('Authorization', `Bearer ${tokenClaimingAdmin}`);
    expectError(adminRoute, 403, 'INSUFFICIENT_ROLE');
  });

  it('rejects a token for a non-existent user id', async () => {
    const ghost = jwt.sign({ role: 'admin' }, config.jwt.secret, { subject: randomId(), issuer: config.jwt.issuer, expiresIn: 60 });
    expectError(await ctx.api.get('/api/v1/auth/me').set('Authorization', `Bearer ${ghost}`), 401, 'INVALID_TOKEN');
  });
});

describe('PATCH /api/v1/auth/me', () => {
  it('updates name and roll number', async () => {
    const user = await makeUser();
    const res = await ctx.api.patch('/api/v1/auth/me').set(bearer(user)).send({ name: '  New Name  ', roll_number: 'ROLL-9' });
    const body = expectOk(res);
    expect(body.data).toMatchObject({ name: 'New Name', roll_number: 'ROLL-9' });
  });

  it('can clear the roll number with null', async () => {
    const user = await makeUser({ roll_number: 'ROLL-1' });
    const res = await ctx.api.patch('/api/v1/auth/me').set(bearer(user)).send({ roll_number: null });
    expect(res.body.data.roll_number).toBeNull();
  });

  it('cannot change role, email or active flag through the profile endpoint', async () => {
    const user = await makeUser();
    const res = await ctx.api.patch('/api/v1/auth/me').set(bearer(user)).send({ role: 'admin', email: 'x@y.com', is_active: false });
    expectValidation(res, 'body.role', 'body.email', 'body.is_active');
  });

  it('validates input and rejects an empty body', async () => {
    const user = await makeUser();
    expectValidation(await ctx.api.patch('/api/v1/auth/me').set(bearer(user)).send({}));
    expectValidation(await ctx.api.patch('/api/v1/auth/me').set(bearer(user)).send({ name: 'A' }), 'body.name');
  });

  it('409 when the roll number belongs to someone else', async () => {
    await makeUser({ roll_number: 'TAKEN-1' });
    const user = await makeUser();
    expectError(await ctx.api.patch('/api/v1/auth/me').set(bearer(user)).send({ roll_number: 'taken-1' }), 409, 'ROLL_NUMBER_TAKEN');
  });

  it('401 without a token', async () => {
    expectError(await ctx.api.patch('/api/v1/auth/me').send({ name: 'Nope Nope' }), 401, 'UNAUTHENTICATED');
  });
});

describe('PATCH /api/v1/auth/password', () => {
  it('changes the password, rotates sessions and invalidates older refresh tokens', async () => {
    const user = await makeUser();
    const login = await ctx.api.post('/api/v1/auth/login').send({ email: user.email, password: PASSWORD });
    const oldRefresh = login.body.data.refresh_token;

    const res = await ctx.api
      .patch('/api/v1/auth/password')
      .set(bearer(user))
      .send({ current_password: PASSWORD, new_password: 'BrandNew123' });
    const body = expectOk(res);
    expect(body.data.access_token).toBeTruthy();
    expect(body.data.refresh_token).toBeTruthy();

    // old refresh token is dead
    expect((await ctx.api.post('/api/v1/auth/refresh').send({ refresh_token: oldRefresh })).status).toBe(401);
    // new password works, old one does not
    expect((await ctx.api.post('/api/v1/auth/login').send({ email: user.email, password: 'BrandNew123' })).status).toBe(200);
    expectError(await ctx.api.post('/api/v1/auth/login').send({ email: user.email, password: PASSWORD }), 401, 'INVALID_CREDENTIALS');
  });

  it('rejects a wrong current password with a field-level validation error', async () => {
    const user = await makeUser();
    const res = await ctx.api
      .patch('/api/v1/auth/password')
      .set(bearer(user))
      .send({ current_password: 'Totally0Wrong', new_password: 'BrandNew123' });
    expectValidation(res, 'body.current_password');
  });

  it('rejects a new password equal to the current one or too weak', async () => {
    const user = await makeUser();
    expectValidation(
      await ctx.api.patch('/api/v1/auth/password').set(bearer(user)).send({ current_password: PASSWORD, new_password: PASSWORD }),
      'body.new_password',
    );
    expectValidation(
      await ctx.api.patch('/api/v1/auth/password').set(bearer(user)).send({ current_password: PASSWORD, new_password: 'short' }),
      'body.new_password',
    );
  });

  it('401 without a token', async () => {
    expectError(await ctx.api.patch('/api/v1/auth/password').send({ current_password: 'a', new_password: 'b' }), 401, 'UNAUTHENTICATED');
  });
});
