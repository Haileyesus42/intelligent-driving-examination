import type { Fault } from '@fetena/shared';
import { faultClass, mmss } from '../format';
import type { Observations } from '../types';

interface Props {
  duration: number; t: number; onSeek: (t: number) => void;
  obs: Observations; faults: Fault[]; samples: number[][]; dt: number; limit: number;
  onFault: (f: Fault) => void;
}

/** Stacked timeline: phases, faults, gaze, identity checks and speed, all clickable to jump the replay. */
export function Timeline({ duration, t, onSeek, obs, faults, samples, dt, limit, onFault }: Props) {
  const pct = (s: number) => `${(s / duration) * 100}%`;
  const seek = (e: React.MouseEvent<HTMLElement | SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onSeek(Math.max(0, Math.min(duration, ((e.clientX - r.left) / r.width) * duration)));
  };
  const head = <div className="ph" style={{ left: pct(t) }} />;
  const speedPts = samples.filter((_, i) => i % 4 === 0).map((s) => `${s[0]},${50 - Math.min(40, Math.abs(s[4]!)) / 40 * 50}`).join(' ');
  return (
    <div className="tl">
      <span>Phase</span>
      <div className="trk" onClick={seek}>
        {obs.phases.map(([a, b, name]) => (
          <div key={name} className="phz" style={{ left: pct(a), width: `${((b - a) / duration) * 100}%` }}><span className="phl">{name}</span></div>
        ))}
        {head}
      </div>
      <span>Faults</span>
      <div className="trk" onClick={seek}>
        {faults.map((f) => (
          <button key={f.id} className={`mk ${faultClass(f)}`} style={{ left: pct(f.timeSec) }} aria-label={`Fault ${f.id} at ${mmss(f.timeSec)}: ${f.title}`}
            onClick={(e) => { e.stopPropagation(); onFault(f); }} />
        ))}
        {head}
      </div>
      <span>Driver gaze</span>
      <div className="trk" onClick={seek}>
        {obs.gaze.map(([s, , re], i) => <div key={i} className={`tk ${re ? 're' : ''}`} style={{ left: pct(s) }} />)}
        {head}
      </div>
      <span>Identity</span>
      <div className="trk" onClick={seek}>
        {obs.identity.map(([s], i) => <div key={i} className="dot" style={{ left: pct(s) }} />)}
        {head}
      </div>
      <span>Speed</span>
      <div className="trk ch" onClick={seek}>
        <svg id="chart" viewBox={`0 0 ${duration} 50`} preserveAspectRatio="none" aria-hidden="true">
          <line x1="0" x2={duration} y1={50 - (limit / 40) * 50} y2={50 - (limit / 40) * 50} stroke="var(--coral)" strokeWidth="0.5" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
          <polyline points={speedPts} fill="none" stroke="var(--teal)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        </svg>
        {head}
      </div>
    </div>
  );
}
