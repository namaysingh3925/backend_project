import { z } from 'zod';

export const uuid = z.guid('Must be a valid UUID');
export const idParams = z.object({ id: uuid });

export const email = z
  .string('Email is required')
  .trim()
  .toLowerCase()
  .max(254, 'Email is too long')
  .pipe(z.email('Must be a valid email address'));

export const name = z
  .string('Name is required')
  .trim()
  .min(2, 'Name must be at least 2 characters')
  .max(100, 'Name must be at most 100 characters');

/** bcrypt only uses the first 72 bytes, so cap the length instead of silently truncating. */
export const password = z
  .string('Password is required')
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password must be at most 72 characters')
  .regex(/[A-Za-z]/, 'Password must contain at least one letter')
  .regex(/\d/, 'Password must contain at least one number');

export const rollNumber = z
  .string()
  .trim()
  .min(1, 'Roll number cannot be empty')
  .max(30, 'Roll number must be at most 30 characters')
  .regex(/^[A-Za-z0-9._\-/]+$/, 'Roll number may only contain letters, numbers and . _ - /');

/** ISO 8601 date-time string (e.g. 2026-12-31T23:59:00Z) -> Date. */
export const isoDateTime = z.iso
  .datetime({ offset: true, error: 'Must be an ISO 8601 date-time, e.g. 2026-12-31T23:59:00Z' })
  .transform((value) => new Date(value));

/** "true" | "false" query-string flag -> boolean. */
export const boolFlag = z.enum(['true', 'false'], 'Must be true or false').transform((v) => v === 'true');

export const searchText = z.string().trim().max(100).optional();

export const paginationFields = {
  page: z.coerce.number().int().min(1, 'page must be 1 or more').default(1),
  limit: z.coerce.number().int().min(1, 'limit must be 1 or more').max(100, 'limit must be at most 100').default(20),
};

export const sortOrder = (fallback = 'desc') => z.enum(['asc', 'desc']).default(fallback);

/** Reject an empty PATCH body: at least one property must be present. */
export const atLeastOneField = [
  (value) => Object.values(value).some((v) => v !== undefined),
  { message: 'Provide at least one field to update' },
];
