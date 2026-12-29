import { lazy, Suspense } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { api } from './api';
import { useAuth } from './auth';
import { Shell } from './components/Shell';
import { StateView } from './design/primitives';
import { t } from './design/strings';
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

function RequireRole({ roles, children }: { roles: string[]; children: React.ReactNode }) {
  const { user } = useAuth();
  if (user && !roles.includes(user.role)) {
    return <div className="stack-v"><StateView state="denied" detail={t('noAccessRole')} /><Link to="/sessions">{t('backToSessions')}</Link></div>;
  }
  return <>{children}</>;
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

