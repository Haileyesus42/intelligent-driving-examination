import { lazy, Suspense } from 'react';
import { Link, NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './api';
import { useAuth } from './auth';
import { ROLE_LABEL } from './format';
import { useLoad } from './hooks';
import { AppealPage, AppealsPage } from './pages/Appeals';
import { AuditPage } from './pages/Audit';
import { CandidatePage } from './pages/Candidate';
import { RequestsPage } from './pages/Requests';
import { DevicesPage } from './pages/Devices';
import { HomePage } from './pages/Home';
import { LivePage } from './pages/Live';
import { LoginPage } from './pages/Login';
import { OversightPage } from './pages/Oversight';
import { ReplayPage } from './pages/Replay';
import { ReportPage } from './pages/Report';
import { SessionsPage } from './pages/Sessions';

/** Component gallery. Sample data only; served in development and demo mode. */
const Gallery = lazy(() => import('./design/Gallery'));
/** Layout proposal for the new screens, gated the same way. */
const Preview = lazy(() => import('./preview/Preview'));
function DevRoute({ children }: { children: React.ReactNode }) {
  const cfg = useLoad(() => api.config(), []);
  if (!import.meta.env.DEV && cfg.loading) return <p role="status">Loading…</p>;
  if (!import.meta.env.DEV && !cfg.data?.demoMode) return <Navigate to="/" replace />;
  return <Suspense fallback={<p role="status">Loading…</p>}>{children}</Suspense>;
}

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;

function RequireRole({ roles, children }: { roles: string[]; children: React.ReactNode }) {
  const { user } = useAuth();
  if (user && !roles.includes(user.role)) {
    return <div className="card" role="alert"><h2>No access</h2><p className="note" style={{ marginTop: 6 }}>Your role cannot open this page. <Link to="/sessions">Back to sessions</Link></p></div>;
  }
  return <>{children}</>;
}

function Shell() {
  const { user, signOut, demoMode } = useAuth();
  const loc = useLocation();
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  const canOversee = user.role === 'manager' || user.role === 'auditor';
  const initials = user.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return (
    <div className="app">
      <aside>
        <div className="logo"><span className="mark"><i /></span><span>Fetena<small>Operations</small></span></div>
        <div className="site"><b>Pilot yard 1</b><span>ET-PRACTICAL-B 2027.1</span></div>
        <Link className="portal-link" to="/">← Portal home</Link>
        <nav aria-label="Main">
          <NavLink to="/sessions"><Icon d="M4 6h16M4 12h16M4 18h10" />Sessions</NavLink>
          {canOversee && <NavLink to="/live"><Icon d="M4 6h16v12H4zM9 10l4 2-4 2z" />Live<span className="live-dot nav-live-dot" /></NavLink>}
          <NavLink to="/appeals"><Icon d="M12 3l9 4-9 4-9-4zM3 12l9 4 9-4M3 17l9 4 9-4" />Appeals</NavLink>
          {canOversee && <NavLink to="/oversight"><Icon d="M4 20V10M10 20V4M16 20v-8M22 20H2" />Oversight</NavLink>}
          {canOversee && <NavLink to="/devices"><Icon d="M7 4h10v16H7zM11 17h2" />Devices</NavLink>}
          {canOversee && <NavLink to="/requests"><Icon d="M4 5h16v11H8l-4 4zM8 9h8M8 12h5" />Requests</NavLink>}
          {user.role === 'auditor' && <NavLink to="/audit"><Icon d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />Audit log</NavLink>}
        </nav>
        <div className="sbot">Scores come from versioned rules. Every decision stays auditable.</div>
      </aside>
      <div className="main">
        <div className="bar0">
          <span className="crumb"><b>{ROLE_LABEL[user.role]}</b></span>
          {demoMode && <span className="pill-demo">Mock data · demo mode</span>}
          {canOversee && <Link className="live-chip" to="/live"><span className="live-dot" />1 live</Link>}
          <div className="usr" style={demoMode ? undefined : { marginLeft: 'auto' }}>
            <i aria-hidden="true">{initials}</i><span>{user.name}</span>
            <button onClick={() => void signOut()} style={{ minHeight: 36 }}>Sign out</button>
          </div>
        </div>
        <main><Outlet /></main>
      </div>
    </div>
  );
}

export function App() {
  const { ready } = useAuth();
  if (!ready) return <p className="note" role="status" style={{ padding: 24 }}>Loading…</p>;
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/design" element={<DevRoute><Gallery /></DevRoute>} />
      <Route path="/preview/*" element={<DevRoute><Preview /></DevRoute>} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/candidate" element={<CandidatePage />} />
      <Route path="/sessions/:id/report" element={<ReportPage />} />
      <Route element={<Shell />}>
        <Route path="/sessions" element={<SessionsPage />} />
        <Route path="/live" element={<RequireRole roles={['manager', 'auditor']}><LivePage /></RequireRole>} />
        <Route path="/sessions/:id" element={<ReplayPage />} />
        <Route path="/appeals" element={<AppealsPage />} />
        <Route path="/appeals/:id" element={<AppealPage />} />
        <Route path="/oversight" element={<RequireRole roles={['manager', 'auditor']}><OversightPage /></RequireRole>} />
        <Route path="/devices" element={<RequireRole roles={['manager', 'auditor']}><DevicesPage /></RequireRole>} />
        <Route path="/requests" element={<RequireRole roles={['manager', 'auditor']}><RequestsPage /></RequireRole>} />
        <Route path="/audit" element={<RequireRole roles={['auditor']}><AuditPage /></RequireRole>} />
        <Route path="*" element={<Navigate to="/sessions" replace />} />
      </Route>
    </Routes>
  );
}

