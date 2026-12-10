import { z } from 'zod';
import { atLeastOneField, isoDateTime, paginationFields, searchText, sortOrder, uuid } from './common.js';

export const ASSIGNMENT_STATUSES = ['draft', 'published', 'closed'];

const title = z.string('title is required').trim().min(3, 'Title must be at least 3 characters').max(150);
const description = z.string().trim().max(10000, 'Description must be at most 10000 characters');
const twoDecimals = (n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-9;
const maxPoints = z
  .number('max_points must be a number')
  .positive('max_points must be greater than 0')
  .max(1000, 'max_points must be at most 1000')
  .refine(twoDecimals, 'max_points can have at most 2 decimal places');

export const createAssignmentBody = z.strictObject({
  title,
  description: description.optional(),
  due_at: isoDateTime,
  max_points: maxPoints.default(100),
  allow_late: z.boolean('allow_late must be true or false').default(false),
  status: z.enum(['draft', 'published'], 'status must be draft or published').default('draft'),
});

export const updateAssignmentBody = z
  .strictObject({
    title: title.optional(),
    description: description.optional(),
    due_at: isoDateTime.optional(),
    max_points: maxPoints.optional(),
    allow_late: z.boolean('allow_late must be true or false').optional(),
    status: z.enum(ASSIGNMENT_STATUSES, `status must be one of: ${ASSIGNMENT_STATUSES.join(', ')}`).optional(),
  })
  .refine(...atLeastOneField);

export const listAssignmentsQuery = z.object({
  ...paginationFields,
  search: searchText,
  course_id: uuid.optional(),
  status: z.enum(ASSIGNMENT_STATUSES).optional(),
  due: z.enum(['upcoming', 'past']).optional(),
  sort: z.enum(['due_at', 'created_at', 'title']).default('due_at'),
  order: sortOrder('asc'),
});
