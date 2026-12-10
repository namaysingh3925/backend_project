import multer from 'multer';
import { ZodError } from 'zod';
import { config } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';
import { formatIssues } from './validate.js';

/** Friendly messages for the unique constraints defined in db/migrations. */
const UNIQUE_CONSTRAINTS = {
  users_email_lower_uq: ['EMAIL_TAKEN', 'A user with this email already exists'],
  users_roll_number_uq: ['ROLL_NUMBER_TAKEN', 'A user with this roll number already exists'],
  courses_code_upper_uq: ['COURSE_CODE_EXISTS', 'A course with this code already exists'],
  submissions_assignment_id_student_id_key: [
    'ALREADY_SUBMITTED',
    'You have already submitted this assignment. Update your existing submission instead.',
  ],
  enrollments_course_id_student_id_key: ['ALREADY_ENROLLED', 'The student is already enrolled in this course'],
};

const NETWORK_ERRORS = new Set(['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN']);

function fromMulter(err) {
  switch (err.code) {
    case 'LIMIT_FILE_SIZE':
      return new ApiError(
        413,
        'FILE_TOO_LARGE',
        `Each file must be at most ${(config.uploads.maxFileBytes / 1024 / 1024).toFixed(1)} MB`,
      );
    case 'LIMIT_FILE_COUNT':
    case 'LIMIT_UNEXPECTED_FILE':
      return ApiError.badRequest(
        `Upload at most ${config.uploads.maxFiles} files, using the form field name "files"`,
        'FILE_LIMIT_EXCEEDED',
      );
    default:
      return ApiError.badRequest(`Upload error: ${err.message}`, 'UPLOAD_ERROR');
  }
}

function fromPostgres(err) {
  switch (err.code) {
    case '23505': {
      const [code, message] = UNIQUE_CONSTRAINTS[err.constraint] ?? [
        'DUPLICATE_RESOURCE',
        'A record with the same unique value already exists',
      ];
      return ApiError.conflict(message, code);
    }
    case '23001': // restrict_violation (ON DELETE RESTRICT)
      return ApiError.conflict(
        'This record cannot be deleted because other records depend on it',
        'HAS_DEPENDENCIES',
      );
    case '23503': // foreign_key_violation
      return String(err.detail ?? '').includes('is still referenced')
        ? ApiError.conflict('This record cannot be deleted because other records depend on it', 'HAS_DEPENDENCIES')
        : ApiError.badRequest('A referenced record does not exist', 'INVALID_REFERENCE');
    case '23514':
      return ApiError.badRequest('A value violates a database rule', 'CONSTRAINT_VIOLATION');
    case '22P02':
    case '22007':
    case '22008':
      return ApiError.badRequest('A value has an invalid format', 'INVALID_INPUT');
    case '22001':
      return ApiError.badRequest('A value is too long', 'VALUE_TOO_LONG');
    case '22003':
      return ApiError.badRequest('A numeric value is out of range', 'VALUE_OUT_OF_RANGE');
    default:
      return null;
  }
}

export function toApiError(err) {
  if (err instanceof ApiError) return err;
  if (err instanceof ZodError) return ApiError.validation(formatIssues('body', err));
  if (err instanceof multer.MulterError) return fromMulter(err);

  switch (err?.type) {
    case 'entity.parse.failed':
      return ApiError.badRequest('Request body is not valid JSON', 'INVALID_JSON');
    case 'entity.too.large':
      return new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
    case 'encoding.unsupported':
    case 'charset.unsupported':
      return new ApiError(415, 'UNSUPPORTED_ENCODING', 'Unsupported request encoding');
    default:
  }

  if (err?.name === 'TokenExpiredError') {
    return ApiError.unauthenticated('Access token has expired', 'TOKEN_EXPIRED');
  }
  if (err?.name === 'JsonWebTokenError' || err?.name === 'NotBeforeError') {
    return ApiError.unauthenticated('Invalid access token', 'INVALID_TOKEN');
  }

  if (typeof err?.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code)) {
    const mapped = fromPostgres(err);
    if (mapped) return mapped;
  }
  if (NETWORK_ERRORS.has(err?.code)) {
    return new ApiError(503, 'DATABASE_UNAVAILABLE', 'The database is currently unreachable');
  }

  // Errors raised by Express / body-parser carry their own 4xx status.
  const status = err?.status ?? err?.statusCode;
  if (Number.isInteger(status) && status >= 400 && status < 500) {
    return new ApiError(status, 'BAD_REQUEST', err.expose ? err.message : 'Bad request');
  }

  return new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong on our side');
}

// Express recognises error handlers by their 4-argument signature.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  const apiError = toApiError(err);

  if (apiError.status >= 500) {
    logger.error(`[${req.id}] ${req.method} ${req.originalUrl}`, err);
  }
  if (res.headersSent) return next(err);

  return res.status(apiError.status).json({
    success: false,
    error: {
      code: apiError.code,
      message: apiError.message,
      ...(apiError.details ? { details: apiError.details } : {}),
      requestId: req.id,
    },
  });
}
