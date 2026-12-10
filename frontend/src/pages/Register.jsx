import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth.jsx';
import { ErrorBox, Field } from '../components.jsx';
import { useAction } from '../hooks.js';

export default function Register() {
  const { register } = useAuth();
  const action = useAction();
  const [form, setForm] = useState({ name: '', email: '', password: '', roll_number: '' });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const submit = (e) => {
    e.preventDefault();
    const body = { name: form.name, email: form.email, password: form.password };
    if (form.roll_number.trim()) body.roll_number = form.roll_number.trim();
    action.run(() => register(body));
  };

  return (
    <div className="page-center">
      <form className="card auth-card" onSubmit={submit}>
        <h1>Create a student account</h1>
        <p className="muted">Teachers and admins are added by an administrator.</p>
        <ErrorBox error={action.error} />
        <Field label="Full name" error={action.fields.name}>
          <input value={form.name} onChange={set('name')} required />
        </Field>
        <Field label="Email" error={action.fields.email}>
          <input type="email" value={form.email} onChange={set('email')} autoComplete="email" required />
        </Field>
        <Field label="Password" error={action.fields.password} hint="At least 8 characters, with a letter and a number">
          <input type="password" value={form.password} onChange={set('password')} autoComplete="new-password" required />
        </Field>
        <Field label="Roll number (optional)" error={action.fields.roll_number}>
          <input value={form.roll_number} onChange={set('roll_number')} />
        </Field>
        <button className="btn btn-primary btn-block" disabled={action.busy}>
          {action.busy ? 'Creating account…' : 'Create account'}
        </button>
        <p className="muted center-text">
          Already registered? <Link to="/login">Sign in</Link>
        </p>
      </form>
    </div>
  );
}
