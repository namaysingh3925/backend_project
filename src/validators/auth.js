import { z } from 'zod';
import { atLeastOneField, email, name, password, rollNumber } from './common.js';

export const registerBody = z.strictObject({
  name,
  email,
  password,
  roll_number: rollNumber.optional(),
});

export const loginBody = z.strictObject({
  email,
  password: z.string('Password is required').min(1, 'Password is required').max(200),
});

export const refreshBody = z.strictObject({
  refresh_token: z.string('refresh_token is required').min(20, 'Invalid refresh token').max(200),
});

export const updateMeBody = z
  .strictObject({
    name: name.optional(),
    roll_number: rollNumber.nullable().optional(),
  })
  .refine(...atLeastOneField);

export const changePasswordBody = z
  .strictObject({
    current_password: z.string('current_password is required').min(1, 'current_password is required').max(200),
    new_password: password,
  })
  .refine((body) => body.current_password !== body.new_password, {
    message: 'New password must be different from the current password',
    path: ['new_password'],
  });
