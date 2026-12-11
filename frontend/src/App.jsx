import { Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router';
import { useAuth } from './auth.jsx';
import { Badge, Spinner } from './components.jsx';
import AssignmentDetail from './pages/AssignmentDetail.jsx';
import Assignments from './pages/Assignments.jsx';
import CourseDetail from './pages/CourseDetail.jsx';
import Courses from './pages/Courses.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import Users from './pages/Users.jsx';

export default function App() {
  const { ready, user } = useAuth();
  if (!ready) {
    return (
      <div className="page-center">
        <Spinner label="Starting…" />
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
      <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />
      <Route element={<RequireUser><Layout /></RequireUser>}>
        <Route index element={<Dashboard />} />
        <Route path="courses" element={<Courses />} />
        <Route path="courses/:id" element={<CourseDetail />} />
        <Route path="assignments" element={<Assignments />} />
        <Route path="assignments/:id" element={<AssignmentDetail />} />
        <Route path="users" element={<AdminOnly><Users /></AdminOnly>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

/** Not logged in: go to the login page, remembering where the user wanted to go. */
function RequireUser({ children }) {
  const { user } = useAuth();
  const location = useLocation();
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  return children;
}

/** Login/register pages: once logged in, continue to the page that was originally requested. */
function GuestOnly({ children }) {
  const { user } = useAuth();
  const location = useLocation();
  if (!user) return children;
  const from = location.state?.from;
  return <Navigate to={from ? `${from.pathname}${from.search ?? ''}` : '/'} replace />;
}

/** Admin-only pages explain why access is refused instead of silently redirecting. */
function AdminOnly({ children }) {
  const { user, logout } = useAuth();
  if (user.role === 'admin') return children;
  return (
    <div className="card">
      <h1>Admins only</h1>
      <p>
        This page is for administrators. You are signed in as <strong>{user.name}</strong> ({user.email}),
        who is a <Badge>{user.role}</Badge>.
      </p>
      <p className="muted">Log out and sign in with an admin account to manage users.</p>
      <button type="button" className="btn btn-primary" onClick={logout}>
        Log out
      </button>
    </div>
  );
}

function Layout() {
  const { user, logout } = useAuth();
  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <span className="brand">Assignment Portal</span>
          <nav className="nav">
            <NavLink to="/" end>
              Dashboard
            </NavLink>
            <NavLink to="/courses">Courses</NavLink>
            <NavLink to="/assignments">Assignments</NavLink>
            {user.role === 'admin' && <NavLink to="/users">Users</NavLink>}
          </nav>
          <div className="whoami">
            <span>{user.name}</span>
            <Badge>{user.role}</Badge>
            <button type="button" className="btn btn-small btn-ghost" onClick={logout}>
              Log out
            </button>
          </div>
        </div>
      </header>
      <main className="container">
        <Outlet />
      </main>
    </div>
  );
}
