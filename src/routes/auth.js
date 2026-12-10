import { authController as c } from '../controllers/auth.js';
import { authenticate } from '../middleware/authenticate.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import {
  changePasswordBody,
  loginBody,
  refreshBody,
  registerBody,
  updateMeBody,
} from '../validators/auth.js';
import { createRouter } from './registry.js';

const r = createRouter('/auth');

// Public (rate limited)
r.post('/register', authLimiter, validate({ body: registerBody }), c.register);
r.post('/login', authLimiter, validate({ body: loginBody }), c.login);
r.post('/refresh', authLimiter, validate({ body: refreshBody }), c.refresh);
r.post('/logout', validate({ body: refreshBody }), c.logout);

// Any authenticated user
r.get('/me', authenticate, c.me);
r.patch('/me', authenticate, validate({ body: updateMeBody }), c.updateMe);
r.patch('/password', authenticate, validate({ body: changePasswordBody }), c.changePassword);

export default r;
