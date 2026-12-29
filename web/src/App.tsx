import { lazy, Suspense } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { api } from './api';
import { useAuth } from './auth';
import { homeFor, Shell } from './components/Shell';
import { StateView } from './design/primitives';
import { t } from './design/strings';
import { useLoad } from './hooks';
import { AppealPage } from './pages/Appeals';
import { AssessmentPage } from './pages/Assessments';
import { AuditPage } from './pages/Audit';
import { ComparisonPage } from './pages/Comparison';
import { CandidatePage } from './pages/Candidate';
import { RequestsPage } from './pages/Requests';
import { DevicesPage } from './pages/Devices';
import { HomePage } from './pages/Home';
import { LivePage } from './pages/Live';
import { LoginPage } from './pages/Login';
import { OversightPage } from './pages/Oversight';
import { QueuePage } from './pages/Queue';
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
  if (user?.role === 'assessor' && !roles.includes('assessor')) return <Navigate to="/queue" replace />;
  if (user && !roles.includes(user.role)) {
    return <div className="stack-v"><StateView state="denied" detail={t('noAccessRole')} /><Link to={homeFor(user.role)}>{t('backHome')}</Link></div>;
  }
  return <>{children}</>;
}

const STAFF = ['manager', 'auditor', 'reviewer', 'second_reviewer'];

/** Unknown addresses go to the person's own starting page. */
function Home() {
  const { user } = useAuth();
  return <Navigate to={user ? homeFor(user.role) : '/login'} replace />;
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
        <Route path="/sessions" element={<RequireRole roles={STAFF}><SessionsPage /></RequireRole>} />
        <Route path="/live" element={<RequireRole roles={['manager', 'auditor']}><LivePage /></RequireRole>} />
        <Route path="/sessions/:id" element={<RequireRole roles={STAFF}><ReplayPage /></RequireRole>} />
        <Route path="/queue" element={<RequireRole roles={[...STAFF, 'assessor']}><QueuePage /></RequireRole>} />
        <Route path="/appeals" element={<Navigate to="/queue?type=appeal" replace />} />
        <Route path="/appeals/:id" element={<RequireRole roles={STAFF}><AppealPage /></RequireRole>} />
        <Route path="/assessments" element={<Navigate to="/queue" replace />} />
        <Route path="/assessments/:id" element={<RequireRole roles={['assessor']}><AssessmentPage /></RequireRole>} />
        <Route path="/sessions/:id/comparison" element={<RequireRole roles={['manager', 'auditor', 'assessor']}><ComparisonPage /></RequireRole>} />
        <Route path="/oversight" element={<RequireRole roles={['manager', 'auditor']}><OversightPage /></RequireRole>} />
        <Route path="/devices" element={<RequireRole roles={['manager', 'auditor']}><DevicesPage /></RequireRole>} />
        <Route path="/requests" element={<RequireRole roles={['manager', 'auditor']}><RequestsPage /></RequireRole>} />
        <Route path="/audit" element={<RequireRole roles={['auditor']}><AuditPage /></RequireRole>} />
        <Route path="*" element={<Home />} />
      </Route>
    </Routes>
  );
}

