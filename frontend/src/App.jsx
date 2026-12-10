import { Navigate, NavLink, Outlet, Route, Routes } from 'react-router';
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
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
      <Route path="/register" element={user ? <Navigate to="/" replace /> : <Register />} />
      <Route element={user ? <Layout /> : <Navigate to="/login" replace />}>
        <Route index element={<Dashboard />} />
        <Route path="courses" element={<Courses />} />
        <Route path="courses/:id" element={<CourseDetail />} />
        <Route path="assignments" element={<Assignments />} />
        <Route path="assignments/:id" element={<AssignmentDetail />} />
        <Route path="users" element={user?.role === 'admin' ? <Users /> : <Navigate to="/" replace />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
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
