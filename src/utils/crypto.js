import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { config } from '../config/env.js';

// ---- passwords (bcrypt) ----------------------------------------------------
export const hashPassword = (plain) => bcrypt.hash(plain, config.bcryptRounds);
export const verifyPassword = (plain, hash) => bcrypt.compare(plain, hash);

let dummyHash;
/** Spend the same time as a real check so login timing doesn't reveal which emails exist. */
export async function burnPasswordCheck(plain) {
  dummyHash ??= await bcrypt.hash('timing-equalizer-password', config.bcryptRounds);
  await bcrypt.compare(plain, dummyHash);
}

// ---- opaque refresh tokens -------------------------------------------------
export const generateRefreshToken = () => crypto.randomBytes(48).toString('base64url');
export const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
