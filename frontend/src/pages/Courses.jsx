import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Async, Badge, Card, Empty, ErrorBox, Field } from '../components.jsx';
import { useAction, useFetch } from '../hooks.js';

export default function Courses() {
  const { user } = useAuth();
  const staff = user.role !== 'student';
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const state = useFetch(`/courses?limit=100&sort=code&order=asc${query ? `&search=${encodeURIComponent(query)}` : ''}`);

  return (
    <>
      <div className="page-header">
        <h1>{user.role === 'student' ? 'My courses' : user.role === 'teacher' ? 'My courses' : 'All courses'}</h1>
        {staff && (
          <button type="button" className="btn btn-primary" onClick={() => setShowForm((v) => !v)}>
            {showForm ? 'Cancel' : '+ New course'}
          </button>
        )}
      </div>

      {showForm && <CreateCourse isAdmin={user.role === 'admin'} />}

      <form
        className="toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(search.trim());
        }}
      >
        <input placeholder="Search by code or title" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button className="btn">Search</button>
      </form>

      <Async state={state}>
        {(courses) =>
          courses.length === 0 ? (
            <Empty>{user.role === 'student' ? 'You are not enrolled in any course yet.' : 'No courses yet.'}</Empty>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Title</th>
                  <th>Teacher</th>
                  <th className="num">Students</th>
                  <th className="num">Assignments</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {courses.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link to={`/courses/${c.id}`}>
                        <strong>{c.code}</strong>
                      </Link>
                    </td>
                    <td>{c.title}</td>
                    <td>{c.teacher.name}</td>
                    <td className="num">{c.student_count}</td>
                    <td className="num">{c.assignment_count}</td>
                    <td>{c.is_archived && <Badge>archived</Badge>}</td>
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

function CreateCourse({ isAdmin }) {
  const navigate = useNavigate();
  const action = useAction();
  const teachers = useFetch(isAdmin ? '/users?role=teacher&is_active=true&limit=100&sort=name&order=asc' : null);
  const [form, setForm] = useState({ code: '', title: '', description: '', teacher_id: '' });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    const body = { code: form.code, title: form.title, description: form.description };
    if (isAdmin) body.teacher_id = form.teacher_id;
    let created;
    const ok = await action.run(async () => {
      created = (await api.post('/courses', body)).data.data;
    });
    if (ok) navigate(`/courses/${created.id}`);
  };

  return (
    <Card title="New course">
      <form onSubmit={submit} className="form">
        <ErrorBox error={action.error} />
        <div className="row">
          <Field label="Code" error={action.fields.code} hint="e.g. CS101">
            <input value={form.code} onChange={set('code')} required />
          </Field>
          <Field label="Title" error={action.fields.title}>
            <input value={form.title} onChange={set('title')} required />
          </Field>
        </div>
        {isAdmin && (
          <Field label="Teacher" error={action.fields.teacher_id}>
            <select value={form.teacher_id} onChange={set('teacher_id')} required>
              <option value="">Select a teacher…</option>
              {(teachers.data ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.email})
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Description" error={action.fields.description}>
          <textarea rows={2} value={form.description} onChange={set('description')} />
        </Field>
        <button className="btn btn-primary" disabled={action.busy}>
          {action.busy ? 'Creating…' : 'Create course'}
        </button>
      </form>
    </Card>
  );
}
