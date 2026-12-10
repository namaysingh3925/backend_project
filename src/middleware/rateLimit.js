import { rateLimit } from 'express-rate-limit';
import { config } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

export function createLimiter({ windowMs, limit, enabled = true, message }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => !enabled,
    handler: (_req, _res, next) =>
      next(new ApiError(429, 'RATE_LIMITED', message ?? 'Too many requests. Please try again later.')),
  });
}

/** Lenient limiter applied to the whole API. */
export const globalLimiter = createLimiter({
  windowMs: config.rateLimit.windowMs,
  limit: config.rateLimit.max,
  enabled: config.rateLimit.enabled,
});

/** Strict limiter for register / login / refresh (brute-force protection). */
export const authLimiter = createLimiter({
  windowMs: config.rateLimit.windowMs,
  limit: config.rateLimit.authMax,
  enabled: config.rateLimit.enabled,
  message: 'Too many authentication attempts. Please wait a few minutes and try again.',
});
