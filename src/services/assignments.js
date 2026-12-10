import { assignmentsRepo } from '../repositories/assignments.js';
import { submissionsRepo } from '../repositories/submissions.js';
import { ApiError } from '../utils/ApiError.js';

/** Allowed lifecycle moves: draft -> published -> closed (and re-open). */
const TRANSITIONS = {
  draft: ['published'],
  published: ['closed', 'draft'],
  closed: ['published'],
};

function assertFuture(dueAt, now) {
  if (dueAt <= now) throw ApiError.field('body.due_at', 'due_at must be in the future');
}

/** Shape an assignment for the caller: staff see counts, students see their own submission. */
async function present(assignment, user, now = new Date()) {
  const out = { ...assignment, is_past_due: new Date(assignment.due_at) <= now };
  if (user.role === 'student') {
    delete out.submission_count;
    out.my_submission = await submissionsRepo.summaryFor(assignment.id, user.id, assignment.due_at);
  }
  return out;
}

export const assignmentsService = {
  async create(user, course, input, now = new Date()) {
    if (course.is_archived) {
      throw ApiError.conflict('Assignments cannot be added to an archived course', 'COURSE_ARCHIVED');
    }
    assertFuture(input.due_at, now);
    const id = await assignmentsRepo.create({
      courseId: course.id,
      title: input.title,
      description: input.description,
      dueAt: input.due_at,
      maxPoints: input.max_points,
      allowLate: input.allow_late,
      status: input.status,
      createdBy: user.id,
    });
    return present(await assignmentsRepo.findDetailed(id), user, now);
  },

  async list(user, query, now = new Date()) {
    const { rows, total } = await assignmentsRepo.list({
      user,
      courseId: query.course_id,
      status: query.status,
      due: query.due,
      search: query.search,
      sort: query.sort,
      order: query.order,
      page: query.page,
      limit: query.limit,
      now,
    });

    if (user.role !== 'student') {
      return { rows: rows.map((a) => ({ ...a, is_past_due: new Date(a.due_at) <= now })), total };
    }
    // One query for all of the student's submissions on this page.
    const mine = await submissionsRepo.summariesFor(rows.map((a) => a.id), user.id);
    return {
      rows: rows.map(({ submission_count: _hidden, ...a }) => ({
        ...a,
        is_past_due: new Date(a.due_at) <= now,
        my_submission: mine.get(a.id)
          ? { ...mine.get(a.id), is_late: new Date(mine.get(a.id).submitted_at) > new Date(a.due_at) }
          : null,
      })),
      total,
    };
  },

  async get(user, assignment) {
    return present(await assignmentsRepo.findDetailed(assignment.id), user);
  },

  async update(user, assignment, input, now = new Date()) {
    if (input.due_at !== undefined) assertFuture(input.due_at, now);

    if (input.max_points !== undefined) {
      const highest = await assignmentsRepo.maxGrade(assignment.id);
      if (highest !== null && input.max_points < highest) {
        throw ApiError.conflict(
          `max_points cannot be lower than an existing grade (highest grade is ${highest})`,
          'GRADE_EXCEEDS_MAX_POINTS',
        );
      }
    }

    let publishedAt;
    if (input.status !== undefined && input.status !== assignment.status) {
      if (!TRANSITIONS[assignment.status].includes(input.status)) {
        throw ApiError.conflict(
          `Status cannot change from "${assignment.status}" to "${input.status}"`,
          'INVALID_STATUS_TRANSITION',
        );
      }
      if (input.status === 'draft' && (await assignmentsRepo.submissionCount(assignment.id)) > 0) {
        throw ApiError.conflict(
          'An assignment cannot go back to draft after students have submitted',
          'INVALID_STATUS_TRANSITION',
        );
      }
      if (input.status === 'published' && !assignment.published_at) publishedAt = now;
    }

    await assignmentsRepo.update(assignment.id, {
      title: input.title,
      description: input.description,
      due_at: input.due_at,
      max_points: input.max_points,
      allow_late: input.allow_late,
      status: input.status,
      published_at: publishedAt,
    });
    return present(await assignmentsRepo.findDetailed(assignment.id), user, now);
  },

  async remove(assignment) {
    const submissions = await assignmentsRepo.submissionCount(assignment.id);
    if (submissions > 0) {
      throw ApiError.conflict(
        'Students have already submitted this assignment. Close it instead of deleting it.',
        'HAS_DEPENDENCIES',
        { dependencies: { submissions } },
      );
    }
    await assignmentsRepo.remove(assignment.id);
  },

  stats: (assignment) => assignmentsRepo.stats(assignment),
};
