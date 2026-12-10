import { Link } from 'react-router';
import { useAuth } from '../auth.jsx';
import { Async, Badge, Card, Empty, Stat, fromNow } from '../components.jsx';
import { useFetch } from '../hooks.js';

export default function Dashboard() {
  const { user } = useAuth();
  const state = useFetch('/dashboard');

  return (
    <>
      <h1>Welcome, {user.name.split(' ')[0]}</h1>
      <Async state={state}>
        {(d) => (d.role === 'admin' ? <AdminView d={d} /> : d.role === 'teacher' ? <TeacherView d={d} /> : <StudentView d={d} />)}
      </Async>
    </>
  );
}

function AdminView({ d }) {
  return (
    <>
      <div className="stats">
        <Stat label="Users" value={d.users.total} />
        <Stat label="Teachers" value={d.users.teachers} />
        <Stat label="Students" value={d.users.students} />
        <Stat label="Courses" value={d.courses.total} />
        <Stat label="Published assignments" value={d.assignments.published} />
        <Stat label="Submissions" value={d.submissions.total} />
        <Stat label="Waiting to be graded" value={d.submissions.pending_grading} />
        <Stat label="Inactive accounts" value={d.users.inactive} />
      </div>
      <p className="muted">
        Manage <Link to="/users">users</Link> or browse all <Link to="/courses">courses</Link>.
      </p>
    </>
  );
}

function TeacherView({ d }) {
  return (
    <>
      <div className="stats">
        <Stat label="Active courses" value={d.courses.active} />
        <Stat label="Students" value={d.students} />
        <Stat label="Published assignments" value={d.assignments.published} />
        <Stat label="Waiting to be graded" value={d.pending_grading} />
      </div>
      <div className="grid-2">
        <Card title="Upcoming deadlines">
          {d.upcoming_deadlines.length === 0 ? (
            <Empty>No upcoming deadlines.</Empty>
          ) : (
            <ul className="list">
              {d.upcoming_deadlines.map((a) => (
                <li key={a.id}>
                  <Link to={`/assignments/${a.id}`}>{a.title}</Link>
                  <span className="muted">
                    {a.course.code} · due {fromNow(a.due_at)} · {a.submission_count} submitted
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Waiting to be graded">
          {d.to_grade.length === 0 ? (
            <Empty>Nothing to grade. 🎉</Empty>
          ) : (
            <ul className="list">
              {d.to_grade.map((s) => (
                <li key={s.id}>
                  <Link to={`/assignments/${s.assignment.id}?submission=${s.id}`}>{s.student.name}</Link>
                  <span className="muted">
                    {s.assignment.title} · {fromNow(s.submitted_at)} {s.is_late && <Badge>late</Badge>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

function StudentView({ d }) {
  return (
    <>
      <div className="stats">
        <Stat label="Courses" value={d.courses} />
        <Stat label="To submit" value={d.assignments.pending} />
        <Stat label="Overdue" value={d.assignments.overdue} />
        <Stat label="Average grade" value={d.average_percentage === null ? '—' : `${d.average_percentage}%`} />
      </div>
      <div className="grid-2">
        <Card title="Due soon">
          {d.upcoming.length === 0 ? (
            <Empty>You are all caught up.</Empty>
          ) : (
            <ul className="list">
              {d.upcoming.map((a) => (
                <li key={a.id}>
                  <Link to={`/assignments/${a.id}`}>{a.title}</Link>
                  <span className="muted">
                    {a.course.code} · due {fromNow(a.due_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Recent grades">
          {d.recent_grades.length === 0 ? (
            <Empty>No grades yet.</Empty>
          ) : (
            <ul className="list">
              {d.recent_grades.map((g) => (
                <li key={g.submission_id}>
                  <Link to={`/assignments/${g.assignment.id}`}>{g.assignment.title}</Link>
                  <span className="muted">
                    {g.course.code} · <strong>{g.grade}</strong> / {g.max_points}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
