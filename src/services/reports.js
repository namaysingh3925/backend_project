import { coursesRepo } from '../repositories/courses.js';
import { reportsRepo } from '../repositories/reports.js';

const round2 = (n) => Math.round(n * 100) / 100;

export const reportsService = {
  /**
   * Course gradebook: assignments (columns) x students (rows).
   * Staff get every enrolled student; a student gets only their own row.
   */
  async gradebook(user, course) {
    const onlyStudent = user.role === 'student' ? user.id : undefined;
    const [details, assignments, students, submissions] = await Promise.all([
      coursesRepo.findDetailed(course.id, { includeDrafts: false }),
      reportsRepo.gradebookAssignments(course.id),
      reportsRepo.gradebookStudents(course.id, onlyStudent),
      reportsRepo.gradebookSubmissions(course.id, onlyStudent),
    ]);

    const byKey = new Map(submissions.map((s) => [`${s.assignment_id}:${s.student_id}`, s]));

    const rows = students.map((student) => {
      let earned = 0;
      let possible = 0;
      let graded = 0;
      let submitted = 0;
      const grades = {};

      for (const a of assignments) {
        const s = byKey.get(`${a.id}:${student.id}`);
        grades[a.id] = s ? { submission_id: s.id, status: s.status, grade: s.grade, is_late: s.is_late } : null;
        if (s) submitted += 1;
        if (s?.status === 'graded') {
          graded += 1;
          earned += s.grade;
          possible += a.max_points;
        }
      }

      return {
        student,
        grades,
        summary: {
          submitted,
          graded,
          not_submitted: assignments.length - submitted,
          points_earned: round2(earned),
          points_possible: round2(possible),
          percentage: possible > 0 ? round2((earned / possible) * 100) : null,
        },
      };
    });

    return {
      course: { id: details.id, code: details.code, title: details.title, teacher: details.teacher },
      assignments,
      students: rows,
    };
  },

  /** Role-aware dashboard numbers. */
  async dashboard(user, now = new Date()) {
    if (user.role === 'admin') {
      const c = await reportsRepo.adminCounts();
      return {
        role: 'admin',
        users: { total: c.users_total, admins: c.admins, teachers: c.teachers, students: c.students, inactive: c.inactive_users },
        courses: { total: c.courses_total, archived: c.courses_archived },
        assignments: {
          total: c.assignments_total,
          draft: c.assignments_draft,
          published: c.assignments_published,
          closed: c.assignments_closed,
        },
        submissions: { total: c.submissions_total, graded: c.submissions_graded, pending_grading: c.submissions_pending },
      };
    }

    if (user.role === 'teacher') {
      const [c, upcoming, toGrade] = await Promise.all([
        reportsRepo.teacherCounts(user.id),
        reportsRepo.teacherUpcoming(user.id, now),
        reportsRepo.teacherToGrade(user.id),
      ]);
      return {
        role: 'teacher',
        courses: { total: c.courses_total, active: c.courses_active },
        students: c.students,
        assignments: { total: c.assignments_total, published: c.assignments_published },
        pending_grading: c.pending_grading,
        upcoming_deadlines: upcoming,
        to_grade: toGrade,
      };
    }

    const [c, upcoming, recent] = await Promise.all([
      reportsRepo.studentCounts(user.id, now),
      reportsRepo.studentUpcoming(user.id, now),
      reportsRepo.studentRecentGrades(user.id),
    ]);
    return {
      role: 'student',
      courses: c.courses,
      assignments: {
        total: c.assignments,
        submitted: c.submitted,
        graded: c.graded,
        pending: c.pending,
        overdue: c.overdue,
      },
      average_percentage: c.average_percentage,
      upcoming,
      recent_grades: recent,
    };
  },
};
