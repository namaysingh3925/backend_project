/** Small shared UI pieces. */

export function Spinner({ label = 'Loading…' }) {
  return (
    <div className="spinner" role="status">
      <span className="spinner-dot" /> {label}
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="alert alert-error" role="alert">
      <span>{error}</span>
      {onRetry && (
        <button type="button" className="btn btn-small" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Notice({ children, tone = 'info' }) {
  return <div className={`alert alert-${tone}`}>{children}</div>;
}

/** Render loading / error / content for a useFetch() result. */
export function Async({ state, children }) {
  if (state.loading && !state.data) return <Spinner />;
  if (state.error) return <ErrorBox error={state.error} onRetry={state.reload} />;
  if (!state.data) return null;
  return children(state.data, state.meta);
}

export function Empty({ children }) {
  return <p className="empty">{children}</p>;
}

const TONES = {
  draft: 'gray',
  published: 'green',
  closed: 'red',
  submitted: 'blue',
  graded: 'green',
  late: 'orange',
  admin: 'purple',
  teacher: 'blue',
  student: 'gray',
  archived: 'gray',
  inactive: 'red',
  active: 'green',
};

export function Badge({ children, tone }) {
  return <span className={`badge badge-${tone ?? TONES[children] ?? 'gray'}`}>{children}</span>;
}

/** A student's own status for an assignment row. */
export function MyStatus({ a }) {
  const s = a.my_submission;
  if (!s) return a.is_past_due ? <Badge tone="red">missing</Badge> : <span className="muted">not submitted</span>;
  if (s.status === 'graded') {
    return (
      <strong>
        {s.grade} / {a.max_points}
      </strong>
    );
  }
  return (
    <>
      <Badge>submitted</Badge> {s.is_late && <Badge>late</Badge>}
    </>
  );
}

export function Stat({ label, value }) {
  return (
    <div className="stat">
      <div className="stat-value">{value ?? '—'}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

export function Field({ label, error, children, hint }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && !error && <span className="field-hint">{hint}</span>}
      {error && <span className="field-error">{error}</span>}
    </label>
  );
}

export function Card({ title, actions, children }) {
  return (
    <section className="card">
      {(title || actions) && (
        <header className="card-header">
          {title && <h2>{title}</h2>}
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

// ---- formatting ---------------------------------------------------------------
export const fmtDateTime = (value) =>
  value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';

export const fmtSize = (bytes) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** "in 3 days" / "2 hours ago" */
export function fromNow(value) {
  const diff = new Date(value).getTime() - Date.now();
  const abs = Math.abs(diff);
  const units = [
    ['day', 86_400_000],
    ['hour', 3_600_000],
    ['minute', 60_000],
  ];
  const [unit, ms] = units.find(([, size]) => abs >= size) ?? ['minute', 60_000];
  const n = Math.max(1, Math.round(abs / ms));
  return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(diff < 0 ? -n : n, unit);
}
