import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth.jsx';
import { Async, Badge, Empty, MyStatus, fmtDateTime, fromNow } from '../components.jsx';
import { useFetch } from '../hooks.js';

const FILTERS = [
  ['', 'All'],
  ['upcoming', 'Upcoming'],
  ['past', 'Past due'],
];

export default function Assignments() {
  const { user } = useAuth();
  const staff = user.role !== 'student';
  const [due, setDue] = useState('');
  const state = useFetch(`/assignments?limit=100${due ? `&due=${due}` : ''}`);

  return (
    <>
      <h1>Assignments</h1>
      <div className="tabs">
        {FILTERS.map(([value, label]) => (
          <button key={value} type="button" className={due === value ? 'active' : ''} onClick={() => setDue(value)}>
            {label}
          </button>
        ))}
      </div>
      <Async state={state}>
        {(items) =>
          items.length === 0 ? (
            <Empty>No assignments here.</Empty>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Course</th>
                  <th>Due</th>
                  <th>Status</th>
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
                      <Link to={`/courses/${a.course.id}`}>{a.course.code}</Link>
                    </td>
                    <td>
                      {fmtDateTime(a.due_at)} <span className="muted">({fromNow(a.due_at)})</span>
                    </td>
                    <td>
                      <Badge>{a.status}</Badge>
                    </td>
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
