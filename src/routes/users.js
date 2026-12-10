import { usersController as c } from '../controllers/users.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { idParams } from '../validators/common.js';
import { createUserBody, listUsersQuery, updateUserBody } from '../validators/users.js';
import { createRouter } from './registry.js';

const r = createRouter('/users');
const adminOnly = [authenticate, authorize('admin')];

r.post('/', ...adminOnly, validate({ body: createUserBody }), c.create);
r.get('/', ...adminOnly, validate({ query: listUsersQuery }), c.list);
r.get('/:id', ...adminOnly, validate({ params: idParams }), c.get);
r.patch('/:id', ...adminOnly, validate({ params: idParams, body: updateUserBody }), c.update);
r.delete('/:id', ...adminOnly, validate({ params: idParams }), c.remove);

export default r;
