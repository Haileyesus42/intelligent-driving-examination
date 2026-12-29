import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { homeFor } from '../components/Shell';

const DEMO = [
  ['manager', 'Centre manager', 'Sees all except audit'],
  ['r05', 'Reviewer R-05', 'Blind appeal A-0093'],
  ['f02', 'Second reviewer F-02', 'Approves overrides'],
  ['auditor', 'Auditor A-01', 'Audit chain'],
] as const;

const Point = ({ children }: { children: React.ReactNode }) => (
  <li><span className="login-check" aria-hidden="true">✓</span><span>{children}</span></li>
);

export function LoginPage() {
  const { user, signIn, demoMode } = useAuth();
  const from = (useLocation().state as { from?: string } | null)?.from;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Signing in re-renders with a user, and this sends them on.
  if (user) return <Navigate to={from ?? homeFor(user.role)} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try { await signIn(username, password); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not sign in'); }
    finally { setBusy(false); }
  };

  return (
    <div className="login-shell">
      <section className="login-brand">
        <Link className="lp-brand" to="/" aria-label="Fetena portal home">
          <span className="mark"><i /></span>
          <span>Fetena<span className="lp-brand-sub">Assessment Portal</span></span>
        </Link>
        <div className="login-brand-copy">
          <span className="lp-eyebrow">Evidence-based practical driving assessment</span>
          <h1>Every test should be explainable.</h1>
          <p>Identity, vehicle dynamics and rule-based scoring — one auditable record.</p>
          <ul className="login-points">
            <Point>Blind appeal review.</Point>
            <Point>Two-human overrides; AI can only challenge.</Point>
            <Point>Hash-chained audit trail.</Point>
          </ul>
        </div>
        <div className="login-brand-foot">
          {demoMode ? <span className="lp-demo-pill">Demo environment · sample data</span> : null}
          <Link to="/candidate" className="login-foot-link">Candidate portal →</Link>
        </div>
      </section>

      <section className="login-panel">
        <div className="login-wrap">
          <Link to="/" className="login-back">← Back to portal</Link>
          <form className="login-card form" onSubmit={(e) => void submit(e)} aria-labelledby="lh">
            <div className="login-card-head">
              <span className="lp-micro">Fetena Assessment Portal</span>
              <h2 id="lh">Sign in</h2>
              <p className="note">Staff sign-in.</p>
            </div>
            <div>
              <label htmlFor="u">Username</label>
              <input id="u" className="login-input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
            </div>
            <div>
              <label htmlFor="p">Password</label>
              <input id="p" type="password" className="login-input" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
            </div>
            <p className="err" role="alert">{error}</p>
            <button className="pri login-submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
            <div className="login-links">
              <Link to="/candidate">I am a candidate</Link>
              <Link to="/">Portal home</Link>
            </div>
          </form>

          {demoMode && (
            <details className="demo-details" open>
              <summary>Demo access <span>Mock data · password: <b>Demo-Passw0rd!</b></span></summary>
              <div className="demo-accounts">
                {DEMO.map(([u, n, d]) => (
                  <button key={u} type="button" className="demo-account" onClick={() => { setUsername(u); setPassword('Demo-Passw0rd!'); }}>
                    <span>{n}</span>
                    <small>{d}</small>
                  </button>
                ))}
              </div>
            </details>
          )}
        </div>
      </section>
    </div>
  );
}
