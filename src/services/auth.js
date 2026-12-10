import { config } from '../config/env.js';
import { db } from '../db/index.js';
import { refreshTokensRepo } from '../repositories/refreshTokens.js';
import { usersRepo } from '../repositories/users.js';
import { ApiError } from '../utils/ApiError.js';
import {
  burnPasswordCheck,
  generateRefreshToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from '../utils/crypto.js';
import { ACCESS_TOKEN_SECONDS, signAccessToken } from '../utils/jwt.js';

const invalidCredentials = () => ApiError.unauthenticated('Invalid email or password', 'INVALID_CREDENTIALS');

/** Create a short-lived access JWT plus a rotating, hashed-at-rest refresh token. */
async function issueTokens(user, ex = db) {
  const refreshToken = generateRefreshToken();
  await refreshTokensRepo.create(
    {
      userId: user.id,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + config.jwt.refreshTtlDays * 86_400_000),
    },
    ex,
  );
  return {
    access_token: signAccessToken(user),
    refresh_token: refreshToken,
    token_type: 'Bearer',
    expires_in: ACCESS_TOKEN_SECONDS,
  };
}

export const authService = {
  /** Public self-registration. Always creates a STUDENT — privileged roles are created by an admin. */
  async register({ name, email, password, roll_number }) {
    const user = await usersRepo.create({
      name,
      email,
      passwordHash: await hashPassword(password),
      role: 'student',
      rollNumber: roll_number ?? null,
    });
    return { user, ...(await issueTokens(user)) };
  },

  async login({ email, password }) {
    const found = await usersRepo.findByEmailWithHash(email);
    if (!found) {
      await burnPasswordCheck(password);
      throw invalidCredentials();
    }
    if (!(await verifyPassword(password, found.password_hash))) throw invalidCredentials();
    if (!found.is_active) {
      throw ApiError.forbidden('Your account has been deactivated. Contact an administrator.', 'ACCOUNT_DISABLED');
    }

    const user = await usersRepo.touchLastLogin(found.id);
    return { user, ...(await issueTokens(user)) };
  },

  /** Exchange a refresh token for a new pair. The old token is revoked (rotation). */
  async refresh(rawToken) {
    const record = await refreshTokensRepo.findByHash(hashToken(rawToken));
    if (!record) throw ApiError.unauthenticated('Invalid refresh token', 'INVALID_REFRESH_TOKEN');

    if (record.revoked_at) {
      // A revoked token being replayed means it may have been stolen: sign everything out.
      await refreshTokensRepo.revokeAllForUser(record.user_id);
      throw ApiError.unauthenticated(
        'This refresh token was already used. All sessions were signed out for your safety.',
        'REFRESH_TOKEN_REUSED',
      );
    }
    if (new Date(record.expires_at) <= new Date()) {
      throw ApiError.unauthenticated('Refresh token has expired. Please log in again.', 'REFRESH_TOKEN_EXPIRED');
    }

    const user = await usersRepo.findById(record.user_id);
    if (!user) throw ApiError.unauthenticated('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
    if (!user.is_active) throw ApiError.forbidden('Your account has been deactivated', 'ACCOUNT_DISABLED');

    return db.transaction(async (tx) => {
      const revoked = await refreshTokensRepo.revokeIfActive(record.id, tx);
      if (revoked === 0) {
        throw ApiError.unauthenticated('This refresh token was already used', 'REFRESH_TOKEN_REUSED');
      }
      return { user, ...(await issueTokens(user, tx)) };
    });
  },

  /** Idempotent: unknown or already-revoked tokens are ignored. */
  async logout(rawToken) {
    const record = await refreshTokensRepo.findByHash(hashToken(rawToken));
    if (record && !record.revoked_at) await refreshTokensRepo.revokeIfActive(record.id);
  },

  async getProfile(userId) {
    return usersRepo.findById(userId);
  },

  async updateProfile(userId, { name, roll_number }) {
    return usersRepo.update(userId, { name, roll_number });
  },

  /** Verifies the current password, sets the new one and signs out every other session. */
  async changePassword(userId, { current_password, new_password }) {
    const hash = await usersRepo.findHashById(userId);
    if (!hash || !(await verifyPassword(current_password, hash))) {
      throw ApiError.field('body.current_password', 'Current password is incorrect');
    }
    const newHash = await hashPassword(new_password);

    return db.transaction(async (tx) => {
      const user = await usersRepo.update(userId, { password_hash: newHash }, tx);
      await refreshTokensRepo.revokeAllForUser(userId, tx);
      return { user, ...(await issueTokens(user, tx)) };
    });
  },
};
