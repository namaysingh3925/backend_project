import { ApiError } from '../utils/ApiError.js';

/** Role-based access control. Must run after `authenticate`. Usage: authorize('admin', 'teacher') */
export const authorize = (...roles) => (req, _res, next) => {
  if (!req.user) return next(ApiError.unauthenticated());
  if (!roles.includes(req.user.role)) {
    return next(
      ApiError.forbidden(`This action requires one of these roles: ${roles.join(', ')}`, 'INSUFFICIENT_ROLE'),
    );
  }
  return next();
};
