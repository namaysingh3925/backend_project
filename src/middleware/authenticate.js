import { ApiError } from '../utils/ApiError.js';
import { verifyAccessToken } from '../utils/jwt.js';
import { usersRepo } from '../repositories/users.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Verifies the `Authorization: Bearer <jwt>` header and loads the user from the database.
 * Loading the user on every request means role changes and deactivation take effect at once,
 * not when the token eventually expires.
 */
export async function authenticate(req, _res, next) {
  const header = req.get('authorization') ?? '';
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    throw ApiError.unauthenticated('Missing or malformed Authorization header. Use: Bearer <token>');
  }

  const payload = verifyAccessToken(token);
  if (!UUID.test(payload.sub ?? '')) {
    throw ApiError.unauthenticated('Invalid access token', 'INVALID_TOKEN');
  }

  const user = await usersRepo.findById(payload.sub);
  if (!user) throw ApiError.unauthenticated('The account for this token no longer exists', 'INVALID_TOKEN');
  if (!user.is_active) throw ApiError.forbidden('Your account has been deactivated', 'ACCOUNT_DISABLED');

  req.user = {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    roll_number: user.roll_number,
  };
  next();
}
