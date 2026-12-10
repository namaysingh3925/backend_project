import { z } from 'zod';
import { atLeastOneField, boolFlag, email, paginationFields, searchText, sortOrder, uuid } from './common.js';

const code = z
  .string('code is required')
  .trim()
  .min(2, 'Course code must be at least 2 characters')
  .max(20, 'Course code must be at most 20 characters')
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Course code may contain letters, numbers, - and _')
  .transform((value) => value.toUpperCase());

const title = z.string('title is required').trim().min(3, 'Title must be at least 3 characters').max(150);
const description = z.string().trim().max(2000, 'Description must be at most 2000 characters');

export const createCourseBody = z.strictObject({
  code,
  title,
  description: description.optional(),
  teacher_id: uuid.optional(),
});

export const updateCourseBody = z
  .strictObject({
    code: code.optional(),
    title: title.optional(),
    description: description.optional(),
    is_archived: z.boolean('is_archived must be true or false').optional(),
    teacher_id: uuid.optional(),
  })
  .refine(...atLeastOneField);

export const listCoursesQuery = z.object({
  ...paginationFields,
  search: searchText,
  is_archived: boolFlag.optional(),
  teacher_id: uuid.optional(),
  sort: z.enum(['created_at', 'title', 'code']).default('created_at'),
  order: sortOrder('desc'),
});

// ---- roster -----------------------------------------------------------------
const unique = (list) => [...new Set(list)];

export const enrollBody = z
  .strictObject({
    student_ids: z.array(uuid).max(100, 'At most 100 students per request').transform(unique).optional(),
    emails: z.array(email).max(100, 'At most 100 students per request').transform(unique).optional(),
  })
  .refine((b) => (b.student_ids?.length ?? 0) + (b.emails?.length ?? 0) > 0, {
    message: 'Provide at least one student id or email',
  });

export const rosterQuery = z.object({
  ...paginationFields,
  search: searchText,
});

export const courseStudentParams = z.object({ id: uuid, studentId: uuid });
