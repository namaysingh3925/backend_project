import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, downloadFile, errorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Async, Badge, Card, Empty, ErrorBox, Field, Notice, Stat, fmtDateTime, fmtSize, fromNow } from '../components.jsx';
import { useAction, useFetch } from '../hooks.js';

const MAX_FILES = 3;
const ACCEPT = '.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.md,.csv,.zip,.png,.jpg,.jpeg,.ipynb,.py,.js,.java,.c,.cpp,.html,.css,.json';

export default function AssignmentDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const state = useFetch(`/assignments/${id}`);

  return (
    <Async state={state}>
      {(a) => (
        <>
          <p className="crumbs">
            <Link to="/courses">Courses</Link> / <Link to={`/courses/${a.course.id}`}>{a.course.code}</Link> / {a.title}
          </p>
          <div className="page-header">
            <div>
              <h1>
                {a.title} <Badge>{a.status}</Badge>
              </h1>
              <p className="muted">
                Due {fmtDateTime(a.due_at)} ({fromNow(a.due_at)}) · {a.max_points} points ·{' '}
                {a.allow_late ? 'late submissions accepted' : 'no late submissions'}
              </p>
            </div>
          </div>
          {a.description && <p className="prewrap">{a.description}</p>}
          {user.role === 'student' ? <StudentView a={a} onChange={state.reload} /> : <StaffView a={a} onChange={state.reload} />}
        </>
      )}
    </Async>
  );
}

// ---- shared -----------------------------------------------------------------------
function FileList({ submissionId, files, onRemove }) {
  const [error, setError] = useState(null);
  if (!files.length) return <p className="muted">No files attached.</p>;
  const download = async (file) => {
    setError(null);
    try {
      await downloadFile(submissionId, file);
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <>
      <ErrorBox error={error} />
      <ul className="files">
        {files.map((f) => (
          <li key={f.id}>
            <button type="button" className="link" onClick={() => download(f)}>
              📄 {f.original_name}
            </button>
            <span className="muted">{fmtSize(f.size_bytes)}</span>
            {onRemove && (
              <button type="button" className="btn btn-small btn-ghost" onClick={() => onRemove(f)}>
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function SubmissionContent({ s }) {
  return (
    <>
      {s.content_text && <p className="prewrap answer">{s.content_text}</p>}
      {s.link_url && (
        <p>
          🔗{' '}
          <a href={s.link_url} target="_blank" rel="noreferrer noopener">
            {s.link_url}
          </a>
        </p>
      )}
    </>
  );
}

function pickFiles(input, setError) {
  const files = [...input.files];
  if (files.length > MAX_FILES) {
    setError(`You can attach at most ${MAX_FILES} files.`);
    input.value = '';
    return [];
  }
  setError(null);
  return files;
}

// ---- student ----------------------------------------------------------------------
function StudentView({ a, onChange }) {
  const open = a.status === 'published' && (!a.is_past_due || a.allow_late);
  if (a.my_submission) return <MySubmission id={a.my_submission.id} a={a} open={open} onChange={onChange} />;
  if (!open) {
    return <Notice tone="warning">{a.status === 'closed' ? 'This assignment is closed.' : 'The deadline has passed.'} You did not submit.</Notice>;
  }
  return <SubmitForm a={a} onSubmitted={onChange} />;
}

function SubmitForm({ a, onSubmitted }) {
  const action = useAction();
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [files, setFiles] = useState([]);
  const [fileError, setFileError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    const form = new FormData();
    if (text.trim()) form.append('content_text', text);
    if (link.trim()) form.append('link_url', link.trim());
    for (const f of files) form.append('files', f);
    const ok = await action.run(() => api.post(`/assignments/${a.id}/submissions`, form));
    if (ok) onSubmitted();
  };

  return (
    <Card title="Submit your work">
      {a.is_past_due && <Notice tone="warning">The deadline has passed. Your submission will be marked late.</Notice>}
      <form onSubmit={submit} className="form">
        <ErrorBox error={action.error} />
        <Field label="Answer" error={action.fields.content_text}>
          <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write your answer or notes…" />
        </Field>
        <Field label="Link (optional)" error={action.fields.link_url} hint="e.g. your GitHub repository">
          <input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" />
        </Field>
        <Field label={`Files (up to ${MAX_FILES}, 4 MB each)`} error={fileError}>
          <input type="file" multiple accept={ACCEPT} onChange={(e) => setFiles(pickFiles(e.target, setFileError))} />
        </Field>
        <button className="btn btn-primary" disabled={action.busy}>
          {action.busy ? 'Submitting…' : 'Submit'}
        </button>
      </form>
    </Card>
  );
}

function MySubmission({ id, a, open, onChange }) {
  const state = useFetch(`/submissions/${id}`);
  const action = useAction();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ content_text: '', link_url: '' });
  const [fileError, setFileError] = useState(null);

  const refresh = () => {
    state.reload();
    onChange();
  };

  return (
    <Async state={state}>
      {(s) => {
        const editable = open && s.status === 'submitted';

        const startEdit = () => {
          setDraft({ content_text: s.content_text ?? '', link_url: s.link_url ?? '' });
          setEditing(true);
        };
        const save = async (e) => {
          e.preventDefault();
          const ok = await action.run(() =>
            api.patch(`/submissions/${s.id}`, {
              content_text: draft.content_text.trim() ? draft.content_text : null,
              link_url: draft.link_url.trim() ? draft.link_url.trim() : null,
            }),
          );
          if (ok) {
            setEditing(false);
            refresh();
          }
        };
        const addFiles = async (input) => {
          const files = pickFiles(input, setFileError);
          if (!files.length) return;
          const form = new FormData();
          for (const f of files) form.append('files', f);
          await action.run(() => api.post(`/submissions/${s.id}/files`, form));
          input.value = '';
          refresh();
        };
        const removeFile = async (file) => {
          if (!window.confirm(`Remove ${file.original_name}?`)) return;
          await action.run(() => api.delete(`/submissions/${s.id}/files/${file.id}`));
          refresh();
        };
        const withdraw = async () => {
          if (!window.confirm('Withdraw your submission? You can submit again before the deadline.')) return;
          const ok = await action.run(() => api.delete(`/submissions/${s.id}`));
          if (ok) onChange();
        };

        return (
          <Card
            title="Your submission"
            actions={
              <>
                <Badge>{s.status}</Badge> {s.is_late && <Badge>late</Badge>}
              </>
            }
          >
            <p className="muted">Submitted {fmtDateTime(s.submitted_at)}</p>
            <ErrorBox error={action.error} />

            {s.status === 'graded' && (
              <div className="grade-box">
                <div className="grade-value">
                  {s.grade} <span>/ {a.max_points}</span>
                </div>
                {s.feedback && <p className="prewrap">{s.feedback}</p>}
              </div>
            )}

            {editing ? (
              <form onSubmit={save} className="form">
                <Field label="Answer" error={action.fields.content_text}>
                  <textarea rows={5} value={draft.content_text} onChange={(e) => setDraft({ ...draft, content_text: e.target.value })} />
                </Field>
                <Field label="Link" error={action.fields.link_url}>
                  <input type="url" value={draft.link_url} onChange={(e) => setDraft({ ...draft, link_url: e.target.value })} />
                </Field>
                <div className="actions">
                  <button className="btn btn-primary" disabled={action.busy}>
                    Save changes
                  </button>
                  <button type="button" className="btn" onClick={() => setEditing(false)}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <SubmissionContent s={s} />
            )}

            <h3>Files</h3>
            <FileList submissionId={s.id} files={s.files} onRemove={editable ? removeFile : null} />

            {editable && !editing && (
              <div className="actions">
                <button type="button" className="btn" onClick={startEdit}>
                  Edit answer
                </button>
                {s.files.length < MAX_FILES && (
                  <label className="btn">
                    Add files
                    <input type="file" multiple accept={ACCEPT} hidden onChange={(e) => addFiles(e.target)} />
                  </label>
                )}
                <button type="button" className="btn btn-danger" onClick={withdraw}>
                  Withdraw
                </button>
              </div>
            )}
            {fileError && <ErrorBox error={fileError} />}
            {!editable && s.status === 'submitted' && <p className="muted">Submissions are closed. Waiting for grading.</p>}
          </Card>
        );
      }}
    </Async>
  );
}

// ---- teacher / admin --------------------------------------------------------------
const NEXT_STATUS = {
  draft: [['published', 'Publish']],
  published: [['closed', 'Close submissions']],
  closed: [['published', 'Reopen']],
};

function StaffView({ a, onChange }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const selected = params.get('submission');
  const action = useAction();
  const stats = useFetch(`/assignments/${a.id}/stats`);
  const subs = useFetch(`/submissions?assignment_id=${a.id}&limit=100&sort=submitted_at&order=asc`);

  const setStatus = (status) =>
    action.run(async () => {
      await api.patch(`/assignments/${a.id}`, { status });
      onChange();
    });

  const remove = async () => {
    if (!window.confirm(`Delete "${a.title}"?`)) return;
    const ok = await action.run(() => api.delete(`/assignments/${a.id}`));
    if (ok) navigate(`/courses/${a.course.id}`);
  };

  const afterGrade = () => {
    subs.reload();
    stats.reload();
  };

  return (
    <>
      <div className="actions">
        {NEXT_STATUS[a.status].map(([status, label]) => (
          <button key={status} type="button" className="btn btn-primary" onClick={() => setStatus(status)} disabled={action.busy}>
            {label}
          </button>
        ))}
        {a.submission_count === 0 && (
          <button type="button" className="btn btn-danger" onClick={remove} disabled={action.busy}>
            Delete assignment
          </button>
        )}
      </div>
      <ErrorBox error={action.error} />

      <Async state={stats}>
        {(st) => (
          <div className="stats">
            <Stat label="Enrolled" value={st.enrolled} />
            <Stat label="Submitted" value={st.submitted} />
            <Stat label="Graded" value={st.graded} />
            <Stat label="Waiting" value={st.pending_grading} />
            <Stat label="Late" value={st.late} />
            <Stat label="Average" value={st.average_grade ?? '—'} />
          </div>
        )}
      </Async>

      <div className="grid-2 grid-wide-left">
        <Card title="Submissions">
          <Async state={subs}>
            {(items) =>
              items.length === 0 ? (
                <Empty>No submissions yet.</Empty>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Submitted</th>
                      <th>Status</th>
                      <th className="num">Grade</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((s) => (
                      <tr
                        key={s.id}
                        className={`clickable ${selected === s.id ? 'selected' : ''}`}
                        onClick={() => setParams({ submission: s.id })}
                      >
                        <td>
                          {s.student.name}
                          <div className="muted">{s.student.roll_number ?? s.student.email}</div>
                        </td>
                        <td>
                          {fmtDateTime(s.submitted_at)} {s.is_late && <Badge>late</Badge>}
                        </td>
                        <td>
                          <Badge>{s.status}</Badge>
                        </td>
                        <td className="num">{s.grade ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            }
          </Async>
        </Card>
        {selected ? (
          <GradePanel key={selected} id={selected} maxPoints={a.max_points} onGraded={afterGrade} />
        ) : (
          <Card title="Grade">
            <Empty>Select a submission to review and grade it.</Empty>
          </Card>
        )}
      </div>

      <Async state={stats}>
        {(st) =>
          st.missing_students.length > 0 && (
            <Card title={`Not submitted (${st.missing})`}>
              <p>{st.missing_students.map((m) => m.name).join(', ')}</p>
            </Card>
          )
        }
      </Async>
    </>
  );
}

function GradePanel({ id, maxPoints, onGraded }) {
  const state = useFetch(`/submissions/${id}`);
  const action = useAction();
  const [form, setForm] = useState(null);

  return (
    <Async state={state}>
      {(s) => {
        const values = form ?? { grade: s.grade ?? '', feedback: s.feedback ?? '' };
        const save = async (e) => {
          e.preventDefault();
          const ok = await action.run(() =>
            api.patch(`/submissions/${s.id}/grade`, {
              grade: Number(values.grade),
              feedback: values.feedback.trim() ? values.feedback : null,
            }),
          );
          if (ok) {
            setForm(null);
            state.reload();
            onGraded();
          }
        };
        return (
          <Card title={s.student.name} actions={<Badge>{s.status}</Badge>}>
            <p className="muted">
              Submitted {fmtDateTime(s.submitted_at)} {s.is_late && <Badge>late</Badge>}
            </p>
            <SubmissionContent s={s} />
            <FileList submissionId={s.id} files={s.files} />
            <form onSubmit={save} className="form grade-form">
              <ErrorBox error={action.error} />
              <Field label={`Grade (out of ${maxPoints})`} error={action.fields.grade}>
                <input
                  type="number"
                  min="0"
                  max={maxPoints}
                  step="0.01"
                  value={values.grade}
                  onChange={(e) => setForm({ ...values, grade: e.target.value })}
                  required
                />
              </Field>
              <Field label="Feedback" error={action.fields.feedback}>
                <textarea rows={3} value={values.feedback} onChange={(e) => setForm({ ...values, feedback: e.target.value })} />
              </Field>
              <button className="btn btn-primary" disabled={action.busy}>
                {action.busy ? 'Saving…' : s.status === 'graded' ? 'Update grade' : 'Save grade'}
              </button>
            </form>
          </Card>
        );
      }}
    </Async>
  );
}
