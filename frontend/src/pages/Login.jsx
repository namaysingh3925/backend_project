import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth.jsx';
import { ErrorBox, Field } from '../components.jsx';
import { useAction } from '../hooks.js';

export default function Login() {
  const { login } = useAuth();
  const action = useAction();
  const [form, setForm] = useState({ email: '', password: '' });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const submit = (e) => {
    e.preventDefault();
    action.run(() => login(form.email, form.password));
  };

  return (
    <div className="page-center">
      <form className="card auth-card" onSubmit={submit}>
        <h1>Sign in</h1>
        <p className="muted">Assignment Submission System</p>
        <ErrorBox error={action.error} />
        <Field label="Email" error={action.fields.email}>
          <input type="email" value={form.email} onChange={set('email')} autoComplete="email" required />
        </Field>
        <Field label="Password" error={action.fields.password}>
          <input type="password" value={form.password} onChange={set('password')} autoComplete="current-password" required />
        </Field>
        <button className="btn btn-primary btn-block" disabled={action.busy}>
          {action.busy ? 'Signing in…' : 'Sign in'}
        </button>
        <p className="muted center-text">
          New student? <Link to="/register">Create an account</Link>
        </p>
      </form>
    </div>
  );
}
