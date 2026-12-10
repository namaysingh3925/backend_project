import { Router } from 'express';
import assignments from './assignments.js';
import auth from './auth.js';
import courses from './courses.js';
import health from './health.js';
import reports from './reports.js';
import submissions from './submissions.js';
import users from './users.js';

/** All feature routers. Each one is created with createRouter(base) so it is also recorded in the registry. */
export const routers = [health, auth, users, courses, assignments, submissions, reports];

const api = Router();
for (const r of routers) api.use(r.base, r.router);

export default api;
