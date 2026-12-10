import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { ApiError } from './ApiError.js';

const ALGORITHM = 'HS256';

/** "15m" | "2h" | "7d" | "900" -> seconds (used for the `expires_in` field). */
function ttlToSeconds(ttl) {
  const match = /^(\d+)\s*([smhd]?)$/i.exec(String(ttl).trim());
  if (!match) return 900;
  const unit = { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[match[2].toLowerCase()];
  return Number(match[1]) * unit;
}

export const ACCESS_TOKEN_SECONDS = ttlToSeconds(config.jwt.accessTtl);

export function signAccessToken(user) {
  return jwt.sign({ role: user.role }, config.jwt.secret, {
    algorithm: ALGORITHM,
    subject: user.id,
    issuer: config.jwt.issuer,
    expiresIn: ACCESS_TOKEN_SECONDS,
  });
}

export function verifyAccessToken(token) {
  try {
    return jwt.verify(token, config.jwt.secret, {
      algorithms: [ALGORITHM],
      issuer: config.jwt.issuer,
    });
  } catch (err) {
    if (err?.name === 'TokenExpiredError') {
      throw ApiError.unauthenticated('Access token has expired. Refresh it or log in again.', 'TOKEN_EXPIRED');
    }
    throw ApiError.unauthenticated('Invalid access token', 'INVALID_TOKEN');
  }
}
