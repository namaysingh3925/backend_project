import { db } from '../db/index.js';

export const refreshTokensRepo = {
  async create({ userId, tokenHash, expiresAt }, ex = db) {
    await ex.query('INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)', [
      userId,
      tokenHash,
      expiresAt,
    ]);
  },

  async findByHash(tokenHash, ex = db) {
    const { rows } = await ex.query(
      'SELECT id, user_id, expires_at, revoked_at FROM refresh_tokens WHERE token_hash = $1',
      [tokenHash],
    );
    return rows[0] ?? null;
  },

  /** Returns 1 if this call revoked the token, 0 if it was already revoked. */
  async revokeIfActive(id, ex = db) {
    const { rowCount } = await ex.query(
      'UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL',
      [id],
    );
    return rowCount;
  },

  async revokeAllForUser(userId, ex = db) {
    await ex.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [
      userId,
    ]);
  },
};
