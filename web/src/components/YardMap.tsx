import type { Fault } from '@fetena/shared';
import { faultClass } from '../format';
import type { Track } from '../types';

export const sampleAt = (samples: number[][], dt: number, t: number): number[] =>
  samples[Math.max(0, Math.min(samples.length - 1, Math.round(t / dt)))] ?? [0, 0, 0, 0, 0, 0];

interface Props {
  track: Track;
  samples: number[][];
  dt: number;
  /** Current time in seconds. Omit for a still picture. */
  t?: number;
  faults?: Fault[];
  selectedId?: number | null;
  onPin?: (f: Fault) => void;
  /** Zoom on a point (used for the evidence stills in the report). */
  focus?: { x: number; y: number };
  label?: string;
  /** Small fault pins and no halo, so a zoomed view does not cover the boundary being judged. */
  slim?: boolean;
}

/** The surveyed yard drawn from API data: roads, markings, cones, the drive so far, the car and fault pins. */
export function YardMap({ track, samples, dt, t, faults = [], selectedId, onPin, focus, label, slim }: Props) {
  const live = t !== undefined;
  const cur = live ? sampleAt(samples, dt, t) : null;
  const trailEnd = live ? Math.round(t / dt) : 0;
  const trail = live ? samples.slice(0, trailEnd + 1).filter((_, i) => i % 2 === 0).map((s) => `${s[1]},${s[2]}`).join(' ') : '';
  const full = samples.filter((_, i) => i % 6 === 0).map((s) => `${s[1]},${s[2]}`).join(' ');
  const [vx, vy, vw, vh] = track.viewBox;
  const vb = focus ? `${focus.x - 12} ${focus.y - 8} 24 16` : `${vx} ${vy} ${vw} ${vh}`;
  const phase = track.signalPhases.find((p) => live && t >= p[0] && t < p[1])?.[2] ?? 'green';
  const h = track.hatch;
  return (
    <svg className={focus ? 'map-svg zoomed' : 'map-svg'} viewBox={vb} role="img" aria-label={label ?? 'Yard map showing the drive'} style={focus ? { aspectRatio: '24/16' } : undefined}>
      <rect className="gr" x={vx} y={vy} width={vw} height={vh} />
      {track.roads.map((r, i) => <path key={`e${i}`} className="rdw" d={r.d} strokeWidth={r.width + 0.4} strokeLinecap={r.cap} strokeLinejoin={r.join} />)}
      {track.roads.map((r, i) => <path key={`r${i}`} className="rd" d={r.d} strokeWidth={r.width} strokeLinecap={r.cap} strokeLinejoin={r.join} />)}
      <rect className="slb" x={h.x} y={h.y} width={h.w} height={h.h} />
      <path className="slh" d={`M${h.x} ${h.y + 3.5}H${h.x + h.w}`} strokeWidth="0.2" strokeDasharray="1 1" />
      {track.lines.map((l, i) => <path key={i} className={l.kind === 'kerb' ? 'kb' : 'pt'} d={l.d} strokeWidth={l.width} />)}
      {track.cones.map((c, i) => <circle key={i} className="cone" cx={c[0]} cy={c[1]} r={c[2]} />)}
      <g>
        <rect x={track.signal.x - 0.5} y={track.signal.y - 0.5} width="1" height="2.4" fill="#222" rx="0.3" />
        <circle className={`sg ${phase === 'green' ? '' : phase}`} cx={track.signal.x} cy={track.signal.y + 0.7} r="0.45" />
      </g>
      <g className="lbl">{track.labels.map((l) => <text key={l.text} x={l.x} y={l.y} textAnchor={l.anchor ?? 'start'}>{l.text}</text>)}</g>
      <polyline className="fullp" points={full} />
      {live && <polyline id="trail" points={trail} />}
      {faults.map((f) => {
        const p = sampleAt(samples, dt, f.timeSec);
        if (focus && Math.hypot(p[1]! - focus.x, p[2]! - focus.y) > 14) return null;
        return (
          <g key={f.id} className="pin" transform={`translate(${p[1]} ${p[2]})${slim ? ' scale(0.4)' : ''}`}
             onClick={onPin ? () => onPin(f) : undefined} role={onPin ? 'button' : undefined} aria-label={onPin ? `Fault ${f.id}: ${f.title}` : undefined}>
            {selectedId === f.id && <circle r="2.6" fill="none" stroke="var(--coral)" strokeWidth="0.35" />}
            <circle r="1.55" className={`s-${faultClass(f)}`} />
            <text y="0.8">{f.id}</text>
          </g>
        );
      })}
      {cur && (
        <g transform={`translate(${cur[1]} ${cur[2]}) rotate(${cur[3]})`}>
          {!slim && <circle className="halo" r="3.2" />}
          <rect className="car" x="-1.8" y="-0.9" width="3.6" height="1.8" rx="0.5" />
          <rect className="wind" x="0.3" y="-0.65" width="0.8" height="1.3" rx="0.2" />
        </g>
      )}
    </svg>
  );
}
