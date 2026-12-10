import { z } from 'zod';
import { atLeastOneField, boolFlag, paginationFields, sortOrder, uuid } from './common.js';

/** Multipart forms send "" for blank fields; treat that as "not provided". */
const blankToUndefined = (schema) => z.preprocess((v) => (v === '' ? undefined : v), schema);

const contentText = z.string('content_text must be text').trim().max(20000, 'content_text must be at most 20000 characters');
const linkUrl = z
  .string('link_url must be text')
  .trim()
  .max(2000, 'link_url must be at most 2000 characters')
  .pipe(z.url({ protocol: /^https?$/, error: 'link_url must be a valid http(s) URL' }));

const twoDecimals = (n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-9;

/** Body of POST /assignments/:id/submissions (JSON or multipart form fields). */
export const createSubmissionBody = z.strictObject({
  content_text: blankToUndefined(contentText.optional()),
  link_url: blankToUndefined(linkUrl.optional()),
});

/** PATCH /submissions/:id — send null to clear a field. */
export const updateSubmissionBody = z
  .strictObject({
    content_text: contentText.nullable().optional(),
    link_url: linkUrl.nullable().optional(),
  })
  .refine(...atLeastOneField);

/** POST /submissions/:id/files carries only files: reject any extra form fields. */
export const addFilesBody = z.strictObject({});

export const gradeBody = z.strictObject({
  grade: z
    .number('grade must be a number')
    .min(0, 'grade cannot be negative')
    .max(1000, 'grade must be at most 1000')
    .refine(twoDecimals, 'grade can have at most 2 decimal places'),
  feedback: z.string('feedback must be text').trim().max(5000, 'feedback must be at most 5000 characters').nullable().optional(),
});

export const listSubmissionsQuery = z.object({
  ...paginationFields,
  assignment_id: uuid.optional(),
  course_id: uuid.optional(),
  student_id: uuid.optional(),
  status: z.enum(['submitted', 'graded']).optional(),
  is_late: boolFlag.optional(),
  sort: z.enum(['submitted_at', 'grade', 'created_at']).default('submitted_at'),
  order: sortOrder('desc'),
});

export const submissionFileParams = z.object({ id: uuid, fileId: uuid });
