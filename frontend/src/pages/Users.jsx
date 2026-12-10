import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Async, Badge, Card, Empty, ErrorBox, Field, fmtDateTime } from '../components.jsx';
import { useAction, useFetch } from '../hooks.js';

export default function Users() {
  const { user: me } = useAuth();
  const [role, setRole] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const action = useAction();

  const path = `/users?limit=100&sort=name&order=asc${role ? `&role=${role}` : ''}${query ? `&search=${encodeURIComponent(query)}` : ''}`;
  const state = useFetch(path);

  const toggleActive = (u) =>
    action.run(async () => {
      await api.patch(`/users/${u.id}`, { is_active: !u.is_active });
      state.reload();
    });

  const remove = (u) => {
    if (!window.confirm(`Delete ${u.name}? This cannot be undone.`)) return;
    action.run(async () => {
      await api.delete(`/users/${u.id}`);
      state.reload();
    });
  };

  return (
    <>
      <div className="page-header">
        <h1>Users</h1>
        <button type="button" className="btn btn-primary" onClick={() => setShowForm((v) => !v)}>
          {showForm ? 'Cancel' : '+ New user'}
        </button>
      </div>

      {showForm && (
        <CreateUser
          onCreated={() => {
            setShowForm(false);
            state.reload();
          }}
        />
      )}

      <form
        className="toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(search.trim());
        }}
      >
        <input placeholder="Search name, email or roll number" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">All roles</option>
          <option value="admin">Admins</option>
          <option value="teacher">Teachers</option>
          <option value="student">Students</option>
        </select>
        <button className="btn">Search</button>
      </form>

      <ErrorBox error={action.error} />
      <Async state={state}>
        {(users, meta) =>
          users.length === 0 ? (
            <Empty>No users match.</Empty>
          ) : (
            <>
              <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Roll no.</th>
                    <th>Status</th>
                    <th>Last login</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td>{u.name}</td>
                      <td>{u.email}</td>
                      <td>
                        <Badge>{u.role}</Badge>
                      </td>
                      <td>{u.roll_number ?? '—'}</td>
                      <td>
                        <Badge>{u.is_active ? 'active' : 'inactive'}</Badge>
                      </td>
                      <td className="muted">{fmtDateTime(u.last_login_at)}</td>
                      <td className="num nowrap">
                        {u.id !== me.id && (
                          <>
                            <button type="button" className="btn btn-small" onClick={() => toggleActive(u)} disabled={action.busy}>
                              {u.is_active ? 'Deactivate' : 'Activate'}
                            </button>{' '}
                            <button type="button" className="btn btn-small btn-ghost" onClick={() => remove(u)} disabled={action.busy}>
                              Delete
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              <p className="muted">{meta.pagination.total} user(s)</p>
            </>
          )
        }
      </Async>
    </>
  );
}

function CreateUser({ onCreated }) {
  const action = useAction();
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'teacher', roll_number: '' });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    const body = { name: form.name, email: form.email, password: form.password, role: form.role };
    if (form.roll_number.trim()) body.roll_number = form.roll_number.trim();
    const ok = await action.run(() => api.post('/users', body));
    if (ok) onCreated();
  };

  return (
    <Card title="New user">
      <form onSubmit={submit} className="form">
        <ErrorBox error={action.error} />
        <div className="row">
          <Field label="Full name" error={action.fields.name}>
            <input value={form.name} onChange={set('name')} required />
          </Field>
          <Field label="Email" error={action.fields.email}>
            <input type="email" value={form.email} onChange={set('email')} required />
          </Field>
        </div>
        <div className="row">
          <Field label="Password" error={action.fields.password} hint="8+ characters, a letter and a number">
            <input type="password" value={form.password} onChange={set('password')} autoComplete="new-password" required />
          </Field>
          <Field label="Role" error={action.fields.role}>
            <select value={form.role} onChange={set('role')}>
              <option value="teacher">Teacher</option>
              <option value="student">Student</option>
              <option value="admin">Admin</option>
            </select>
          </Field>
          <Field label="Roll number (students)" error={action.fields.roll_number}>
            <input value={form.roll_number} onChange={set('roll_number')} />
          </Field>
        </div>
        <button className="btn btn-primary" disabled={action.busy}>
          {action.busy ? 'Creating…' : 'Create user'}
        </button>
      </form>
    </Card>
  );
}
