import { reportsController as c } from '../controllers/reports.js';
import { authenticate } from '../middleware/authenticate.js';
import { createRouter } from './registry.js';

const r = createRouter('');

// Role-aware: admin = system-wide, teacher = their courses, student = their own progress.
r.get('/dashboard', authenticate, c.dashboard);

export default r;
