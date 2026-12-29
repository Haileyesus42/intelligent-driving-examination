import { Link } from 'react-router-dom';
import { useAuth } from '../auth';

const Arrow = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" className="lp-arrow"><path d="M4 10h12M11 5l5 5-5 5" /></svg>
);

const Check = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" className="lp-check"><path d="M4 10.5l4 4 8-9" /></svg>
);

const featureIcon = {
  identity: 'M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4Zm-7 8a7 7 0 0 1 14 0',
  measure: 'M4 18V9M9 18V5M14 18v-7M19 18V3',
  decide: 'M12 3l8 4v5c0 4.8-3.2 7.6-8 9-4.8-1.4-8-4.2-8-9V7z',
  audit: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
  appeal: 'M4 5h16v11H8l-4 4zM8 9h8M8 12h5',
} as const;

function Feature({ icon, title, children }: { icon: keyof typeof featureIcon; title: string; children: React.ReactNode }) {
  return (
    <div className="lp-feature">
      <span className="lp-feature-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d={featureIcon[icon]} /></svg></span>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

function Preview() {
  return (
    <div className="lp-preview" aria-label="Example assessment record">
      <div className="lp-preview-top">
        <div>
          <span className="lp-micro">Session S-0418 · Private car</span>
          <strong>Practical test evidence</strong>
        </div>
        <span className="lp-pass">Pass</span>
      </div>
      <div className="lp-preview-grid">
        <div className="lp-preview-map">
          <svg viewBox="0 0 240 140" role="img" aria-label="Track map with vehicle trajectory">
            <rect x="1" y="1" width="238" height="138" rx="12" className="lp-map-bg" />
            <path d="M22 104h46c12 0 20-7 20-18s8-18 20-18h42c12 0 20-7 20-18s8-18 20-18h28" className="lp-map-road" />
            <path d="M62 104c18 0 26-8 28-24s14-24 30-24 24 8 42 8 26 8 28 20" className="lp-map-path" />
            <circle cx="58" cy="104" r="5" className="lp-map-dot" />
            <circle cx="190" cy="28" r="5" className="lp-map-dot" />
            <text x="118" y="124" className="lp-map-label">S-CURVE</text>
            <text x="28" y="24" className="lp-map-label">START</text>
          </svg>
        </div>
        <div className="lp-preview-side">
          <div className="lp-ring">
            <svg viewBox="0 0 120 120" aria-hidden="true">
              <circle cx="60" cy="60" r="48" className="lp-ring-bg" />
              <circle cx="60" cy="60" r="48" className="lp-ring-fg" />
              <text x="60" y="64">78</text>
              <text x="60" y="81" className="lp-ring-sm">evidence score</text>
            </svg>
          </div>
          <span className="lp-rule">Rules ET-PRACTICAL-B 2027.1</span>
        </div>
      </div>
      <div className="lp-preview-faults">
        <div><span className="lp-fdot amber" />Rollback on slope <b>−3</b></div>
        <div><span className="lp-fdot coral" />S-curve boundary <b>−10</b></div>
        <div><span className="lp-fdot green" />Mirror check <b>Verified</b></div>
      </div>
      <div className="lp-preview-foot">
        <span>Fault 4</span>
        <b>RTK + right camera agree within 2 cm</b>
        <span>Sample result</span>
      </div>
    </div>
  );
}

export function HomePage() {
  const { user, demoMode } = useAuth();
  const entry = user ? '/sessions' : '/login';
  return (
    <div className="lp-page">
      <header className="lp-header">
        <div className="lp-header-inner">
          <Link className="lp-brand" to="/" aria-label="Fetena portal home">
            <span className="mark"><i /></span>
            <span>Fetena<span className="lp-brand-sub">Assessment Portal</span></span>
          </Link>
          <nav className="lp-nav" aria-label="Portal">
            <a href="#platform">Platform</a>
            <a href="#institutions">Who it serves</a>
            <a href="#integrity">Integrity</a>
            <a href="#ethiopia">Ethiopia</a>
          </nav>
          <div className="lp-header-actions">
            {demoMode && <span className="lp-demo-pill">Demo environment</span>}
            <Link className="lp-btn lp-btn-ghost" to="/candidate">Candidate access</Link>
            <Link className="lp-btn lp-btn-primary" to={entry}>{user ? 'Open portal' : 'Sign in'} <Arrow /></Link>
          </div>
        </div>
      </header>

      <section className="lp-hero">
        <div className="lp-hero-inner">
          <div className="lp-hero-copy">
            <span className="lp-eyebrow"><span className="lp-pulse" /> Practical driver assessment · Ethiopia</span>
            <h1>A practical driving test you can audit.</h1>
            <p>Vehicle position and driving data, scored against versioned rules and kept as a record.</p>
            <div className="lp-actions">
              <Link className="lp-btn lp-btn-light" to={entry}>{user ? 'Open the portal' : demoMode ? 'Open the demo' : 'Sign in'} <Arrow /></Link>
              <Link className="lp-btn lp-btn-outline" to="/candidate">Candidate portal</Link>
            </div>
            {demoMode && <p className="lp-fine">Demo with sample data. AI perception and video playback are simulated.</p>}
          </div>
          <div className="lp-hero-art">
            <Preview />
          </div>
        </div>
      </section>

      <div className="lp-trustbar">
        <div><Check /><span><b>Blind appeal review</b></span></div>
        <div><Check /><span><b>Two-human overrides</b></span></div>
        <div><Check /><span><b>Hash-chained audit</b></span></div>
        <div><Check /><span><b>Offline-capable kit software</b></span></div>
      </div>

      <section id="platform" className="lp-section">
        <div className="lp-section-head">
          <span className="lp-eyebrow dark">The evidence chain</span>
          <h2>One record. Every angle.</h2>
          
        </div>
        <div className="lp-steps">
          <div className="lp-step"><span>01</span><h3>Identity</h3><p>Planned: Fayda identity check.</p></div>
          <div className="lp-step"><span>02</span><h3>Measure</h3><p>Designed for cameras, GPS and vehicle data.</p></div>
          <div className="lp-step"><span>03</span><h3>Decide</h3><p>Versioned rules. Appeals are reviewed by people.</p></div>
          <div className="lp-step"><span>04</span><h3>Audit</h3><p>Rule, measurement and timestamp. Video clips are planned.</p></div>
          <div className="lp-step"><span>05</span><h3>Appeal</h3><p>A blind reviewer can override a fault; a second must agree.</p></div>
        </div>
      </section>

      <section id="institutions" className="lp-section lp-section-tint">
        <div className="lp-section-head">
          <span className="lp-eyebrow dark">Who it serves</span>
          <h2>Built for the people who run the test.</h2>
          
        </div>
        <div className="lp-role-grid">
          <article className="lp-role"><span className="lp-role-tag">Authority</span><h3>See the system, not just the score.</h3><ul><li>Audit log</li><li>Appeal review</li><li>Oversight figures (illustrative today)</li></ul></article>
          <article className="lp-role"><span className="lp-role-tag">Test centre</span><h3>Run a defensible practical test.</h3><ul><li>Portable kit (planned)</li><li>Rule-based scoring</li><li>Evidence per fault</li></ul></article>
          <article className="lp-role"><span className="lp-role-tag">Schools &amp; fleets</span><h3>Assess before the official test.</h3><ul><li>Mock tests (planned)</li><li>Pre-hire screening (planned)</li><li>Periodic re-assessment (planned)</li></ul></article>
        </div>
      </section>

      <section id="integrity" className="lp-section">
        <div className="lp-section-head">
          <span className="lp-eyebrow dark">Integrity by design</span>
          <h2>No single person can override a fault alone.</h2>
          <p>Assessment and oversight are separate. No candidate fees. No per-pass fees.</p>
        </div>
        <div className="lp-feature-grid">
          <Feature icon="identity" title="Identity, inside the car">Planned: Fayda identity check.</Feature>
          <Feature icon="measure" title="Evidence, not opinion">Each fault shows what was measured and by which source.</Feature>
          <Feature icon="decide" title="Two people to override">An automatic challenge (a template today) is recorded, and a second reviewer must approve.</Feature>
          <Feature icon="audit" title="Audit chain, not a database">Every action is hash-chained.</Feature>
          <Feature icon="appeal" title="Blind appeal review">Reviewer sees the evidence, not the candidate.</Feature>
        </div>
      </section>

      <section id="ethiopia" className="lp-ethiopia">
        <div className="lp-ethiopia-inner">
          <div>
            <span className="lp-eyebrow light">Built for Ethiopia</span>
            <h2>Local identity. Local rules. Local evidence.</h2>
            <p>Designed for Fayda identity, a national rule set and low-infrastructure test centres. Today’s rules are a demonstration set.</p>
          </div>
          <div className="lp-ethiopia-points">
            <div><b>Fayda</b><span>Identity (planned)</span></div>
            <div><b>English</b><span>Reports (Amharic planned)</span></div>
            <div><b>Offline-first</b><span>Kit software</span></div>
            <div><b>Commercial drivers</b><span>Planned reach</span></div>
          </div>
        </div>
      </section>

      <section className="lp-cta">
        <div>
          <span className="lp-eyebrow light">See it for yourself</span>
          <h2>Walk through a test, an appeal and the audit trail.</h2>
          <p>Sign in as manager, reviewer, second reviewer or auditor.</p>
        </div>
        <Link className="lp-btn lp-btn-light" to={entry}>{user ? 'Open the portal' : demoMode ? 'Open the live demo' : 'Sign in'} <Arrow /></Link>
      </section>

      <footer className="lp-footer">
        <div className="lp-footer-inner">
          <Link className="lp-brand" to="/" aria-label="Fetena portal home"><span className="mark"><i /></span><span>Fetena</span></Link>
          <p>Evidence-based practical driving assessment.{demoMode ? ' Demo data.' : ''}</p>
          <div className="lp-footer-links"><Link to="/login">Sign in</Link><Link to="/candidate">Candidate portal</Link><a href="#platform">Platform</a></div>
        </div>
      </footer>
    </div>
  );
}
