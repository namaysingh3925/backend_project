import { randomUUID } from 'node:crypto';
import { config } from '../config/env.js';
import { db } from '../db/index.js';
import { submissionsRepo } from '../repositories/submissions.js';
import { storage } from '../storage/index.js';
import { ApiError } from '../utils/ApiError.js';
import { normalizeOriginalName, safeStorageName } from '../utils/files.js';
import { logger } from '../utils/logger.js';

// ---- business rules ----------------------------------------------------------

/** Can a student still create or change work for this assignment right now? */
function assertOpenForWork({ assignmentStatus, dueAt, allowLate, courseArchived }, now) {
  if (courseArchived) {
    throw ApiError.conflict('This course is archived, so submissions are closed', 'COURSE_ARCHIVED');
  }
  if (assignmentStatus === 'closed') {
    throw ApiError.conflict('This assignment is closed for submissions', 'ASSIGNMENT_CLOSED');
  }
  if (now > new Date(dueAt) && !allowLate) {
    throw ApiError.conflict('The deadline for this assignment has passed', 'DEADLINE_PASSED');
  }
}

function assertStudentCanChange(submission, now) {
  if (submission.status === 'graded') {
    throw ApiError.conflict('This submission has been graded and can no longer be changed', 'SUBMISSION_GRADED');
  }
  assertOpenForWork(
    {
      assignmentStatus: submission.assignment_status,
      dueAt: submission.due_at,
      allowLate: submission.allow_late,
      courseArchived: submission.course_archived,
    },
    now,
  );
}

// ---- file helpers ------------------------------------------------------------

const removeQuietly = async (paths) => {
  if (!paths.length) return;
  try {
    await storage.remove(paths);
  } catch (err) {
    logger.warn('could not remove stored files', paths, err.message);
  }
};

/** Upload multer files to storage. If any upload fails, the ones already stored are removed. */
async function storeFiles(assignmentId, studentId, files) {
  const stored = [];
  try {
    for (const file of files) {
      const originalName = normalizeOriginalName(file.originalname);
      const mimeType = file.mimetype || 'application/octet-stream';
      const storagePath = `${assignmentId}/${studentId}/${randomUUID()}-${safeStorageName(originalName)}`;
      await storage.upload(storagePath, file.buffer, mimeType);
      stored.push({ storage_path: storagePath, original_name: originalName, mime_type: mimeType, size_bytes: file.size });
    }
    return stored;
  } catch (err) {
    await removeQuietly(stored.map((f) => f.storage_path));
    throw err;
  }
}

/** Run DB work that references freshly stored files; undo the uploads if the DB work fails. */
async function withStoredFiles(stored, work) {
  try {
    return await work();
  } catch (err) {
    await removeQuietly(stored.map((f) => f.storage_path));
    throw err;
  }
}

// ---- service -------------------------------------------------------------------

export const submissionsService = {
  async create(user, assignment, body, files, now = new Date()) {
    assertOpenForWork(
      {
        assignmentStatus: assignment.status,
        dueAt: assignment.due_at,
        allowLate: assignment.allow_late,
        courseArchived: assignment.course_archived,
      },
      now,
    );

    const existing = await submissionsRepo.findByAssignmentAndStudent(assignment.id, user.id);
    if (existing) {
      throw ApiError.conflict(
        'You have already submitted this assignment. Update your existing submission instead.',
        'ALREADY_SUBMITTED',
        { submission_id: existing.id },
      );
    }

    const contentText = body.content_text || null;
    const linkUrl = body.link_url || null;
    if (!contentText && !linkUrl && files.length === 0) {
      throw ApiError.validation([
        { path: 'body', message: 'Provide content_text, link_url or at least one file' },
      ]);
    }

    const stored = await storeFiles(assignment.id, user.id, files);
    const id = await withStoredFiles(stored, () =>
      db.transaction(async (tx) => {
        const newId = await submissionsRepo.create(
          { assignmentId: assignment.id, studentId: user.id, contentText, linkUrl, submittedAt: now },
          tx,
        );
        await submissionsRepo.addFiles(newId, stored, tx);
        return newId;
      }),
    );
    return submissionsRepo.findDetailed(id);
  },

  list: (user, query) =>
    submissionsRepo.list({
      user,
      assignmentId: query.assignment_id,
      courseId: query.course_id,
      studentId: query.student_id,
      status: query.status,
      isLate: query.is_late,
      sort: query.sort,
      order: query.order,
      page: query.page,
      limit: query.limit,
    }),

  get: (submission) => submissionsRepo.findDetailed(submission.id),

  async update(submission, body, now = new Date()) {
    assertStudentCanChange(submission, now);

    const nextText = body.content_text !== undefined ? body.content_text : submission.content_text;
    const nextLink = body.link_url !== undefined ? body.link_url : submission.link_url;
    if (!nextText && !nextLink && (await submissionsRepo.fileCount(submission.id)) === 0) {
      throw ApiError.conflict('A submission must keep some content: text, a link or a file', 'EMPTY_SUBMISSION');
    }

    await submissionsRepo.updateContent(submission.id, {
      content_text: body.content_text === undefined ? undefined : body.content_text || null,
      link_url: body.link_url,
      submitted_at: now,
    });
    return submissionsRepo.findDetailed(submission.id);
  },

  async addFiles(submission, files, now = new Date()) {
    assertStudentCanChange(submission, now);
    if (!files.length) {
      throw ApiError.badRequest('Attach at least one file using the form field "files"', 'NO_FILES');
    }
    const existing = await submissionsRepo.fileCount(submission.id);
    if (existing + files.length > config.uploads.maxFiles) {
      throw ApiError.badRequest(
        `A submission can have at most ${config.uploads.maxFiles} files (it already has ${existing})`,
        'FILE_LIMIT_EXCEEDED',
      );
    }

    const stored = await storeFiles(submission.assignment_id, submission.student_id, files);
    await withStoredFiles(stored, () =>
      db.transaction(async (tx) => {
        await submissionsRepo.addFiles(submission.id, stored, tx);
        await submissionsRepo.touchSubmittedAt(submission.id, now, tx);
      }),
    );
    return submissionsRepo.findDetailed(submission.id);
  },

  async removeFile(submission, fileId, now = new Date()) {
    assertStudentCanChange(submission, now);
    const file = await submissionsRepo.findFile(submission.id, fileId);
    if (!file) throw ApiError.notFound('File not found on this submission', 'FILE_NOT_FOUND');

    const remaining = (await submissionsRepo.fileCount(submission.id)) - 1;
    if (remaining === 0 && !submission.content_text && !submission.link_url) {
      throw ApiError.conflict(
        'This is the only content of the submission. Add text, a link or another file first, or delete the submission.',
        'EMPTY_SUBMISSION',
      );
    }

    await db.transaction(async (tx) => {
      await submissionsRepo.deleteFile(file.id, tx);
      await submissionsRepo.touchSubmittedAt(submission.id, now, tx);
    });
    await removeQuietly([file.storage_path]);
  },

  async download(submission, fileId) {
    const file = await submissionsRepo.findFile(submission.id, fileId);
    if (!file) throw ApiError.notFound('File not found on this submission', 'FILE_NOT_FOUND');
    const buffer = await storage.download(file.storage_path);
    return { file, buffer };
  },

  /** Students may withdraw their own ungraded work while the assignment is open; admins may delete any. */
  async remove(user, submission, now = new Date()) {
    if (user.role === 'student') assertStudentCanChange(submission, now);
    const paths = await submissionsRepo.listFilePaths(submission.id);
    await submissionsRepo.remove(submission.id); // file rows cascade
    await removeQuietly(paths);
  },

  async grade(user, submission, { grade, feedback }, now = new Date()) {
    if (grade > submission.max_points) {
      throw ApiError.field('body.grade', `grade cannot be higher than the assignment's max_points (${submission.max_points})`);
    }
    await submissionsRepo.grade(submission.id, { grade, feedback, gradedBy: user.id, gradedAt: now });
    return submissionsRepo.findDetailed(submission.id);
  },
};
