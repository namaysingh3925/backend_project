import { z } from 'zod';
import {
  atLeastOneField,
  boolFlag,
  email,
  name,
  paginationFields,
  password,
  rollNumber,
  searchText,
  sortOrder,
} from './common.js';

export const ROLES = ['admin', 'teacher', 'student'];
const role = z.enum(ROLES, `Role must be one of: ${ROLES.join(', ')}`);

export const createUserBody = z.strictObject({
  name,
  email,
  password,
  role,
  roll_number: rollNumber.optional(),
  is_active: z.boolean('is_active must be true or false').optional(),
});

export const updateUserBody = z
  .strictObject({
    name: name.optional(),
    email: email.optional(),
    password: password.optional(),
    role: role.optional(),
    roll_number: rollNumber.nullable().optional(),
    is_active: z.boolean('is_active must be true or false').optional(),
  })
  .refine(...atLeastOneField);

export const listUsersQuery = z.object({
  ...paginationFields,
  search: searchText,
  role: role.optional(),
  is_active: boolFlag.optional(),
  sort: z.enum(['created_at', 'name', 'email', 'role']).default('created_at'),
  order: sortOrder('desc'),
});
