/**
 * The single source of truth for "who may call what" (route-level role checks).
 * The route-coverage test fails if this list and the app's real routes ever drift apart,
 * and it calls every endpoint as every role to prove the rules are enforced.
 *
 * 'public' = no token needed. Otherwise: the roles allowed past `authorize(...)`.
 * (Ownership / enrollment rules are tested in each module's own test file.)
 */
const ALL = ['admin', 'teacher', 'student'];
const STAFF = ['admin', 'teacher'];

export const accessMatrix = [
  // system
  ['GET', '/api/v1/health', 'public'],

  // auth
  ['POST', '/api/v1/auth/register', 'public'],
  ['POST', '/api/v1/auth/login', 'public'],
  ['POST', '/api/v1/auth/refresh', 'public'],
  ['POST', '/api/v1/auth/logout', 'public'],
  ['GET', '/api/v1/auth/me', ALL],
  ['PATCH', '/api/v1/auth/me', ALL],
  ['PATCH', '/api/v1/auth/password', ALL],

  // users (admin only)
  ['POST', '/api/v1/users', ['admin']],
  ['GET', '/api/v1/users', ['admin']],
  ['GET', '/api/v1/users/:id', ['admin']],
  ['PATCH', '/api/v1/users/:id', ['admin']],
  ['DELETE', '/api/v1/users/:id', ['admin']],

  // courses
  ['POST', '/api/v1/courses', STAFF],
  ['GET', '/api/v1/courses', ALL],
  ['GET', '/api/v1/courses/:id', ALL],
  ['PATCH', '/api/v1/courses/:id', STAFF],
  ['DELETE', '/api/v1/courses/:id', STAFF],

  // roster
  ['GET', '/api/v1/courses/:id/students', STAFF],
  ['POST', '/api/v1/courses/:id/students', STAFF],
  ['DELETE', '/api/v1/courses/:id/students/:studentId', STAFF],

  // assignments
  ['POST', '/api/v1/courses/:id/assignments', STAFF],
  ['GET', '/api/v1/assignments', ALL],
  ['GET', '/api/v1/assignments/:id', ALL],
  ['PATCH', '/api/v1/assignments/:id', STAFF],
  ['DELETE', '/api/v1/assignments/:id', STAFF],
  ['GET', '/api/v1/assignments/:id/stats', STAFF],

  // submissions
  ['POST', '/api/v1/assignments/:id/submissions', ['student']],
  ['GET', '/api/v1/submissions', ALL],
  ['GET', '/api/v1/submissions/:id', ALL],
  ['PATCH', '/api/v1/submissions/:id', ['student']],
  ['DELETE', '/api/v1/submissions/:id', ['admin', 'student']],
  ['POST', '/api/v1/submissions/:id/files', ['student']],
  ['GET', '/api/v1/submissions/:id/files/:fileId', ALL],
  ['DELETE', '/api/v1/submissions/:id/files/:fileId', ['student']],
  ['PATCH', '/api/v1/submissions/:id/grade', STAFF],

  // reports
  ['GET', '/api/v1/courses/:id/gradebook', ALL],
  ['GET', '/api/v1/dashboard', ALL],
].map(([method, path, roles]) => ({ method, path, roles }));

export const ROLES = ALL;
