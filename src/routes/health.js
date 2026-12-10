import { healthController as c } from '../controllers/health.js';
import { createRouter } from './registry.js';

const r = createRouter('');

r.get('/health', c.check);

export default r;
