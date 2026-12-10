import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Async, Badge, Card, Empty, ErrorBox, Field, MyStatus, Notice, fmtDateTime, fromNow } from '../components.jsx';
import { useAction, useFetch } from '../hooks.js';

export default function CourseDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const staff = user.role !== 'student';
  const course = useFetch(`/courses/${id}`);
  const [tab, setTab] = useState('assignments');

  return (
    <Async state={course}>
      {(c) => (
        <>
          <p className="crumbs">
            <Link to="/courses">Courses</Link> / {c.code}
          </p>
          <div className="page-header">
            <div>
              <h1>
                {c.code} · {c.title} {c.is_archived && <Badge>archived</Badge>}
              </h1>
              <p className="muted">
                Teacher: {c.teacher.name} · {c.student_count} students · {c.assignment_count} assignments
              </p>
              {c.description && <p>{c.description}</p>}
            </div>
            {staff && <CourseActions course={c} onChange={course.reload} />}
          </div>

          <div className="tabs">
            <button type="button" className={tab === 'assignments' ? 'active' : ''} onClick={() => setTab('assignments')}>
              Assignments
            </button>
            {staff && (
              <button type="button" className={tab === 'students' ? 'active' : ''} onClick={() => setTab('students')}>
                Students
              </button>
            )}
            <button type="button" className={tab === 'grades' ? 'active' : ''} onClick={() => setTab('grades')}>
              {staff ? 'Gradebook' : 'My grades'}
            </button>
          </div>

          {tab === 'assignments' && <AssignmentsTab course={c} staff={staff} onChange={course.reload} />}
          {tab === 'students' && staff && <StudentsTab course={c} onChange={course.reload} />}
          {tab === 'grades' && <GradesTab courseId={c.id} />}
        </>
      )}
    </Async>
  );
}

function CourseActions({ course, onChange }) {
  const navigate = useNavigate();
  const action = useAction();

  const toggleArchive = () =>
    action.run(async () => {
      await api.patch(`/courses/${course.id}`, { is_archived: !course.is_archived });
      onChange();
    });

  const remove = async () => {
    if (!window.confirm(`Delete course ${course.code}? This cannot be undone.`)) return;
    const ok = await action.run(() => api.delete(`/courses/${course.id}`));
    if (ok) navigate('/courses');
  };

  return (
    <div className="actions-col">
      <div className="actions">
        <button type="button" className="btn" onClick={toggleArchive} disabled={action.busy}>
          {course.is_archived ? 'Unarchive' : 'Archive'}
        </button>
        <button type="button" className="btn btn-danger" onClick={remove} disabled={action.busy}>
          Delete
        </button>
      </div>
      <ErrorBox error={action.error} />
    </div>
  );
}

// ---- assignments ------------------------------------------------------------------
function AssignmentsTab({ course, staff, onChange }) {
  const list = useFetch(`/assignments?course_id=${course.id}&limit=100`);
  const [showForm, setShowForm] = useState(false);

  return (
    <>
      {staff && !course.is_archived && (
        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={() => setShowForm((v) => !v)}>
            {showForm ? 'Cancel' : '+ New assignment'}
          </button>
        </div>
      )}
      {showForm && (
        <CreateAssignment
          courseId={course.id}
          onCreated={() => {
            setShowForm(false);
            list.reload();
            onChange();
          }}
        />
      )}
      <Async state={list}>
        {(items) =>
          items.length === 0 ? (
            <Empty>No assignments yet.</Empty>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Due</th>
                  <th>Status</th>
                  <th className="num">Points</th>
                  <th>{staff ? 'Submissions' : 'My work'}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <Link to={`/assignments/${a.id}`}>{a.title}</Link>
                    </td>
                    <td>
                      {fmtDateTime(a.due_at)} <span className="muted">({fromNow(a.due_at)})</span>
                    </td>
                    <td>
                      <Badge>{a.status}</Badge>
                    </td>
                    <td className="num">{a.max_points}</td>
                    <td>{staff ? a.submission_count : <MyStatus a={a} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        }
      </Async>
    </>
  );
}

const toLocalInput = (d) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function CreateAssignment({ courseId, onCreated }) {
  const action = useAction();
  const [form, setForm] = useState({
    title: '',
    description: '',
    due_at: toLocalInput(new Date(Date.now() + 7 * 86_400_000)),
    max_points: 100,
    allow_late: false,
    publish: true,
  });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    const ok = await action.run(() =>
      api.post(`/courses/${courseId}/assignments`, {
        title: form.title,
        description: form.description,
        due_at: new Date(form.due_at).toISOString(),
        max_points: Number(form.max_points),
        allow_late: form.allow_late,
        status: form.publish ? 'published' : 'draft',
      }),
    );
    if (ok) onCreated();
  };

  return (
    <Card title="New assignment">
      <form onSubmit={submit} className="form">
        <ErrorBox error={action.error} />
        <Field label="Title" error={action.fields.title}>
          <input value={form.title} onChange={set('title')} required />
        </Field>
        <Field label="Instructions" error={action.fields.description}>
          <textarea rows={3} value={form.description} onChange={set('description')} />
        </Field>
        <div className="row">
          <Field label="Due" error={action.fields.due_at}>
            <input type="datetime-local" value={form.due_at} onChange={set('due_at')} required />
          </Field>
          <Field label="Max points" error={action.fields.max_points}>
            <input type="number" min="1" max="1000" step="0.01" value={form.max_points} onChange={set('max_points')} required />
          </Field>
        </div>
        <label className="check">
          <input type="checkbox" checked={form.allow_late} onChange={set('allow_late')} /> Accept late submissions
        </label>
        <label className="check">
          <input type="checkbox" checked={form.publish} onChange={set('publish')} /> Publish now (otherwise saved as a draft)
        </label>
        <button className="btn btn-primary" disabled={action.busy}>
          {action.busy ? 'Saving…' : 'Create assignment'}
        </button>
      </form>
    </Card>
  );
}

// ---- roster -----------------------------------------------------------------------
function StudentsTab({ course, onChange }) {
  const roster = useFetch(`/courses/${course.id}/students?limit=100`);
  const enrollAction = useAction();
  const removeAction = useAction();
  const [emails, setEmails] = useState('');
  const [result, setResult] = useState(null);

  const enroll = async (e) => {
    e.preventDefault();
    const list = emails.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
    if (!list.length) return;
    await enrollAction.run(async () => {
      const res = await api.post(`/courses/${course.id}/students`, { emails: list });
      setResult(res.data.data);
      setEmails('');
      roster.reload();
      onChange();
    });
  };

  const remove = (student) => {
    if (!window.confirm(`Remove ${student.name} from ${course.code}?`)) return;
    removeAction.run(async () => {
      await api.delete(`/courses/${course.id}/students/${student.id}`);
      roster.reload();
      onChange();
    });
  };

  return (
    <div className="grid-2 grid-wide-left">
      <Card title="Enrolled students">
        <ErrorBox error={removeAction.error} />
        <Async state={roster}>
          {(students) =>
            students.length === 0 ? (
              <Empty>No students enrolled yet.</Empty>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Roll no.</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {students.map((s) => (
                    <tr key={s.id}>
                      <td>{s.name}</td>
                      <td>{s.email}</td>
                      <td>{s.roll_number ?? '—'}</td>
                      <td className="num">
                        <button type="button" className="btn btn-small btn-ghost" onClick={() => remove(s)}>
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          }
        </Async>
      </Card>
      <Card title="Enroll students">
        {course.is_archived ? (
          <Notice>This course is archived. Unarchive it to enroll students.</Notice>
        ) : (
          <form onSubmit={enroll} className="form">
            <ErrorBox error={enrollAction.error} />
            <Field label="Student emails" hint="Separate with commas or new lines">
              <textarea rows={4} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="student@school.edu" />
            </Field>
            <button className="btn btn-primary" disabled={enrollAction.busy}>
              {enrollAction.busy ? 'Enrolling…' : 'Enroll'}
            </button>
            {result && (
              <Notice tone="success">
                Enrolled {result.enrolled.length}
                {result.already_enrolled.length > 0 && ` · already enrolled ${result.already_enrolled.length}`}
                {result.not_found.length > 0 && ` · not found: ${result.not_found.join(', ')}`}
              </Notice>
            )}
          </form>
        )}
      </Card>
    </div>
  );
}

// ---- gradebook --------------------------------------------------------------------
function GradesTab({ courseId }) {
  const book = useFetch(`/courses/${courseId}/gradebook`);
  return (
    <Async state={book}>
      {(g) =>
        g.assignments.length === 0 ? (
          <Empty>No published assignments yet.</Empty>
        ) : g.students.length === 0 ? (
          <Empty>No students enrolled yet.</Empty>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Student</th>
                  {g.assignments.map((a) => (
                    <th key={a.id} className="num">
                      <Link to={`/assignments/${a.id}`}>{a.title}</Link>
                      <div className="muted">/ {a.max_points}</div>
                    </th>
                  ))}
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {g.students.map((row) => (
                  <tr key={row.student.id}>
                    <td>
                      {row.student.name}
                      <div className="muted">{row.student.roll_number ?? row.student.email}</div>
                    </td>
                    {g.assignments.map((a) => {
                      const cell = row.grades[a.id];
                      return (
                        <td key={a.id} className="num">
                          {!cell ? <span className="muted">—</span> : cell.status === 'graded' ? cell.grade : <Badge>submitted</Badge>}
                        </td>
                      );
                    })}
                    <td className="num">
                      <strong>{row.summary.percentage === null ? '—' : `${row.summary.percentage}%`}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      }
    </Async>
  );
}
