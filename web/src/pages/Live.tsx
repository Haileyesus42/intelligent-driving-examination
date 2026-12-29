import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { mmss } from '../format';

type FeedKind = 'front' | 'rear' | 'side';

const FEEDS: { id: string; label: string; sub: string; kind: FeedKind }[] = [
  { id: 'lf', label: 'Left side 1', sub: 'Long side · front', kind: 'side' },
  { id: 'front', label: 'Front', sub: 'Forward view', kind: 'front' },
  { id: 'rf', label: 'Right side 1', sub: 'Long side · front', kind: 'side' },
  { id: 'lr', label: 'Left side 2', sub: 'Long side · rear', kind: 'side' },
  { id: 'rear', label: 'Rear', sub: 'Rear view', kind: 'rear' },
  { id: 'rr', label: 'Right side 2', sub: 'Long side · rear', kind: 'side' },
];

function FeedArt({ kind }: { kind: FeedKind }) {
  if (kind === 'side') {
    return (
      <svg viewBox="0 0 320 180" preserveAspectRatio="none" aria-hidden="true">
        <rect width="320" height="180" fill="#0c1e23" />
        <rect y="52" width="320" height="76" fill="#18343b" />
        <path d="M0 90 H320" stroke="#b9cbc9" strokeOpacity=".35" strokeWidth="2" />
        <path d="M0 128 H320" stroke="#b9cbc9" strokeOpacity=".28" strokeWidth="2" />
        <rect x="26" y="44" width="268" height="64" rx="12" fill="#23464e" stroke="#355b63" />
        <path d="M56 75 H264" stroke="#8bb0b5" strokeOpacity=".4" strokeWidth="4" />
      </svg>
    );
  }
  const flip = kind === 'rear';
  return (
    <svg viewBox="0 0 320 180" preserveAspectRatio="none" aria-hidden="true">
      <rect width="320" height="180" fill="#0c1e23" />
      <path d={flip ? 'M0 0 L118 70 H202 L320 0 Z' : 'M0 180 L118 110 H202 L320 180 Z'} fill="#18343b" />
      <path d="M0 70 H320" stroke="#b9cbc9" strokeOpacity=".3" strokeWidth="2" />
      <path d={flip ? 'M156 70 L152 0' : 'M156 110 L152 180'} stroke="#b9cbc9" strokeOpacity=".45" strokeWidth="4" />
      <path d={flip ? 'M164 70 L168 0' : 'M164 110 L168 180'} stroke="#b9cbc9" strokeOpacity=".45" strokeWidth="4" />
    </svg>
  );
}

function CameraFeed({ label, sub, kind }: { label: string; sub: string; kind: FeedKind }) {
  return (
    <div className="live-feed" aria-label={`${label} camera`}>
      <div className="live-feed-head">
        <span><b>{label}</b><small>{sub}</small></span>
        <span className="live-feed-live"><i className="live-dot" />LIVE</span>
      </div>
      <div className="live-feed-art"><FeedArt kind={kind} /><span className="live-feed-time">09:54</span></div>
      <div className="live-feed-foot"><span>Simulated feed</span><span>420p</span></div>
    </div>
  );
}

function BusLayout() {
  return (
    <svg className="bus-layout" viewBox="0 0 220 320" role="img" aria-label="Bus camera layout: two cameras on the left, two on the right, one front, one rear">
      <rect x="54" y="20" width="112" height="280" rx="26" fill="#f5f8f9" stroke="#d5dee1" strokeWidth="2" />
      <rect x="66" y="42" width="88" height="34" rx="8" fill="#dbe7e7" />
      <rect x="66" y="86" width="88" height="184" rx="8" fill="#eef4f3" />
      <path d="M66 270 H154" stroke="#d5dee1" strokeWidth="2" />
      <circle cx="54" cy="80" r="4" fill="#0b6e7f" />
      <circle cx="54" cy="218" r="4" fill="#0b6e7f" />
      <circle cx="166" cy="80" r="4" fill="#0b6e7f" />
      <circle cx="166" cy="218" r="4" fill="#0b6e7f" />
      <circle cx="110" cy="14" r="4" fill="#c4361a" />
      <circle cx="110" cy="306" r="4" fill="#c4361a" />
      <line x1="54" y1="80" x2="30" y2="80" stroke="#9db3b5" strokeWidth="1" />
      <line x1="54" y1="218" x2="30" y2="218" stroke="#9db3b5" strokeWidth="1" />
      <line x1="166" y1="80" x2="190" y2="80" stroke="#9db3b5" strokeWidth="1" />
      <line x1="166" y1="218" x2="190" y2="218" stroke="#9db3b5" strokeWidth="1" />
      <text x="30" y="70" textAnchor="middle" className="bus-label">L1</text>
      <text x="30" y="234" textAnchor="middle" className="bus-label">L2</text>
      <text x="190" y="70" textAnchor="middle" className="bus-label">R1</text>
      <text x="190" y="234" textAnchor="middle" className="bus-label">R2</text>
      <text x="160" y="14" className="bus-label">F</text>
      <text x="160" y="310" className="bus-label">R</text>
      <text x="110" y="166" textAnchor="middle" className="bus-title">BUS</text>
      <text x="110" y="182" textAnchor="middle" className="bus-sub">6 cameras</text>
    </svg>
  );
}

export function LivePage() {
  const [elapsed, setElapsed] = useState(6 * 60 + 42);
  useEffect(() => {
    const id = window.setInterval(() => setElapsed((v) => v + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <>
      <div className="vh live-head">
        <div>
          <span className="live-kicker"><i className="live-dot" /> Live now</span>
          <h1>Bus practical <span className="note">· S-0423</span></h1>
          <p>Tsegaye B. · Bus · Kit K-04 · Started 09:48</p>
        </div>
        <div className="live-head-right">
          <span className="live-status"><span className="st ok">6/6 cameras</span></span>
          <span className="st warn">Recording</span>
          <span className="live-clock">{mmss(elapsed)}</span>
        </div>
      </div>

      <div className="live-grid">
        <div className="live-wall">
          {FEEDS.map((f) => <CameraFeed key={f.id} {...f} />)}
        </div>

        <div className="live-side">
          <div className="card">
            <div className="tb"><h2>Camera layout</h2><span className="tag"><b>6</b> cameras</span></div>
            <BusLayout />
            <div className="live-legend">
              <span><i className="live-legend-dot teal" />2 left</span>
              <span><i className="live-legend-dot teal" />2 right</span>
              <span><i className="live-legend-dot coral" />1 front</span>
              <span><i className="live-legend-dot coral" />1 rear</span>
            </div>
          </div>

          <div className="card">
            <h2>Live telemetry</h2>
            <div className="live-metrics">
              <div><span>Speed</span><b>18 <small>km/h</small></b></div>
              <div><span>Phase</span><b>S-curve</b></div>
              <div><span>Heading</span><b>094°</b></div>
              <div><span>RTK</span><b>Fixed</b></div>
            </div>
          </div>

          <div className="card">
            <h2>Integrity</h2>
            <div className="live-integrity">
              <div><b>6/6</b><span>cameras online</span></div>
              <div><b>4/4</b><span>signals</span></div>
              <div><b>31 GB</b><span>free</span></div>
              <div><b>0</b><span>tamper events</span></div>
            </div>
          </div>
        </div>
      </div>

      <div className="card live-events">
        <div className="tb"><h2>Live events</h2><Link to="/sessions">Back to sessions</Link></div>
        <ul className="log">
          <li><time>09:48</time>Identity verified against Fayda</li>
          <li><time>09:48</time>All 6 cameras online</li>
          <li><time>09:52</time>Left side 2 camera reconnected</li>
          <li><time>09:54</time>S-curve started</li>
        </ul>
      </div>
    </>
  );
}
