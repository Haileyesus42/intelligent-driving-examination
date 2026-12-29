import { distToPolyline, parsePath, type Pt } from './geo.js';
import type { EdgeTrack, KitConfig, Thresholds } from './config.js';
import type { Frame } from './pipeline.js';
import { isRtkFixed } from './pipeline.js';

export interface Measurement { source: string; valueCm?: number; quality: string; used: boolean }
export interface Detection {
  ruleId: string;
  timeSec: number;
  measurement: string;
  confidence: number;
  measurements: Measurement[];
}

type Zone = EdgeTrack['zones'][number];
const inZone = (z: Zone, p: Pt): boolean => p.x >= z.x && p.x <= z.x + z.w && p.y >= z.y && p.y <= z.y + z.h;
const zoneByName = (track: EdgeTrack, name: string): Zone => {
  const z = track.zones.find((q) => q.name === name);
  if (!z) throw new Error(`track has no zone "${name}"`);
  return z;
};
const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Placeholder confidence from RTK quality in the event window. It is NOT a calibrated probability; see docs/EDGE.md. */
function confidence(frames: Frame[], from: number, to: number): { c: number; fixedPct: number } {
  const w = frames.slice(from, to + 1);
  const f = w.length ? w.filter(isRtkFixed).length / w.length : 0;
  return { c: Math.round((0.6 + 0.39 * f) * 100) / 100, fixedPct: Math.round(f * 100) };
}
const rtk = (fixedPct: number): string => `RTK fixed ${fixedPct}%`;

export interface Vehicle { wheelbase: number; track: number; antennaFromRearAxle: number }
/** Wheel contact points from the antenna position and heading. y is down, so "left" of a car heading +x is -y. */
export function wheels(f: { x: number; y: number; h: number }, v: Vehicle): Record<'frontLeft' | 'frontRight' | 'rearLeft' | 'rearRight', Pt> {
  const r = (f.h * Math.PI) / 180;
  const fwd = { x: Math.cos(r), y: Math.sin(r) }, left = { x: Math.sin(r), y: -Math.cos(r) };
  const at = (along: number, side: number): Pt => ({ x: f.x + fwd.x * along + left.x * side, y: f.y + fwd.y * along + left.y * side });
  const front = v.wheelbase - v.antennaFromRearAxle, rear = -v.antennaFromRearAxle, hw = v.track / 2;
  return { frontLeft: at(front, hw), frontRight: at(front, -hw), rearLeft: at(rear, hw), rearRight: at(rear, -hw) };
}
const WHEEL_NAME = { frontLeft: 'front left', frontRight: 'front right', rearLeft: 'rear left', rearRight: 'rear right' } as const;

export function detectSpeed(frames: Frame[], th: Thresholds, hz: number): Detection | null {
  const limit = th.speedLimitKmh + th.speedToleranceKmh;
  let best: { start: number; end: number; peak: number } | null = null;
  for (let i = 0; i < frames.length; ) {
    if (Math.abs(frames[i]!.v) <= limit) { i++; continue; }
    let j = i, peak = 0;
    while (j < frames.length && Math.abs(frames[j]!.v) > limit) { peak = Math.max(peak, Math.abs(frames[j]!.v)); j++; }
    if ((j - i) / hz >= th.speedMinSeconds && (!best || peak > best.peak)) best = { start: i, end: j - 1, peak };
    i = j;
  }
  if (!best) return null;
  const { c, fixedPct } = confidence(frames, best.start, best.end);
  const secs = Math.round((best.end - best.start + 1) / hz);
  return { ruleId: 'YARD_SPEED', timeSec: frames[best.start]!.t, measurement: `${Math.round(best.peak)} km/h for about ${secs} s`, confidence: c, measurements: [{ source: 'RTK GPS + vehicle speed (OBD)', quality: rtk(fixedPct), used: true }] };
}

export function detectHarshBrake(frames: Frame[], th: Thresholds): Detection | null {
  let worst = -1, peak = 0;
  frames.forEach((f, i) => { if (f.v > 5 && -f.a > th.harshBrakeG && -f.a > peak) { peak = -f.a; worst = i; } });
  if (worst < 0) return null;
  const { c, fixedPct } = confidence(frames, Math.max(0, worst - 4), worst + 4);
  return { ruleId: 'HARSH_BRAKE', timeSec: frames[worst]!.t, measurement: `Peak ${peak.toFixed(2)} g`, confidence: c, measurements: [{ source: 'Speed change (OBD + RTK GPS)', quality: rtk(fixedPct), used: true }] };
}

/** Backward movement with reverse not selected, starting in the slope zone. */
export function detectRollback(frames: Frame[], track: EdgeTrack, th: Thresholds): Detection | null {
  const zone = zoneByName(track, track.slope.zone);
  let best: { cm: number; start: number; end: number } | null = null;
  for (let i = 0; i < frames.length; ) {
    const f = frames[i]!;
    if (!(f.dir === -1 && !f.reverse && inZone(zone, f))) { i++; continue; }
    let j = i;
    while (j + 1 < frames.length && frames[j + 1]!.dir === -1 && !frames[j + 1]!.reverse) j++;
    const a = frames[Math.max(0, i - 1)]!, b = frames[Math.min(frames.length - 1, j + 1)]!;
    const cm = Math.hypot(b.x - a.x, b.y - a.y) * 100;
    if (cm > th.rollbackCm && (!best || cm > best.cm)) best = { cm, start: i, end: j };
    i = j + 1;
  }
  if (!best) return null;
  const { c, fixedPct } = confidence(frames, best.start, best.end);
  const cm = Math.round(best.cm);
  return { ruleId: 'SLOPE_ROLLBACK', timeSec: frames[best.start]!.t, measurement: `${cm} cm back`, confidence: c, measurements: [{ source: 'RTK GPS', valueCm: cm, quality: rtk(fixedPct), used: true }] };
}

/** Engine stopped while the car was in use, then restarted. */
export function detectStall(frames: Frame[], hz: number): Detection | null {
  const minLow = Math.max(2, Math.round(hz * 0.5));
  for (let i = 1; i < frames.length; i++) {
    if (frames[i]!.rpm >= 100 || frames[i - 1]!.rpm < 400) continue;
    let j = i;
    while (j < frames.length && frames[j]!.rpm < 100) j++;
    const restarted = j < frames.length && frames.slice(j, j + Math.round(hz * 15)).some((f) => f.rpm > 400);
    if (j - i >= minLow && restarted) {
      return { ruleId: 'STALL', timeSec: frames[i]!.t, measurement: 'Engine stopped while driving', confidence: 0.95, measurements: [{ source: 'Vehicle data (OBD)', quality: 'RPM 0 then restart', used: true }] };
    }
    i = j;
  }
  return null;
}

export function detectBayCorrections(frames: Frame[], track: EdgeTrack, th: Thresholds, hz: number): Detection | null {
  const zone = zoneByName(track, track.bay.zone);
  const minSeg = Math.max(2, Math.round(hz * 0.75));
  const segs: { dir: 1 | -1; start: number }[] = [];
  let run: { dir: 1 | -1; start: number; len: number } | null = null;
  const flush = () => { if (run && run.len >= minSeg && segs[segs.length - 1]?.dir !== run.dir) segs.push({ dir: run.dir, start: run.start }); run = null; };
  frames.forEach((f, i) => {
    if (!inZone(zone, f) || f.dir === 0) { if (!(run && f.dir === 0 && inZone(zone, f))) flush(); return; }
    if (run && run.dir === f.dir) run.len++; else { flush(); run = { dir: f.dir, start: i, len: 1 }; }
  });
  flush();
  const corrections = Math.max(0, segs.length - 1);
  if (corrections <= th.bayCorrections) return null;
  const at = segs[th.bayCorrections + 1]!.start;
  const { c, fixedPct } = confidence(frames, segs[0]!.start, at);
  return { ruleId: 'BAY_CORRECTIONS', timeSec: frames[at]!.t, measurement: `${corrections} corrections`, confidence: c, measurements: [{ source: 'RTK GPS + direction changes', quality: rtk(fixedPct), used: true }] };
}

/** Largest distance any wheel gets beyond the S-curve edge, with a noise margin. */
export function detectSCurve(frames: Frame[], track: EdgeTrack, cfg: KitConfig): Detection | null {
  const zone = zoneByName(track, track.sCurve.zone);
  const line = parsePath(track.sCurve.path)[0]!;
  const margin = cfg.thresholds.boundaryNoiseCm / 100;
  let worst: { over: number; i: number; wheel: keyof ReturnType<typeof wheels> } | null = null, first = -1;
  frames.forEach((f, i) => {
    if (!inZone(zone, f)) return;
    const w = wheels(f, cfg.vehicle);
    for (const k of Object.keys(w) as (keyof typeof w)[]) {
      const over = distToPolyline(w[k], line) - track.sCurve.halfWidthM;
      if (over > margin) { if (first < 0) first = i; if (!worst || over > worst.over) worst = { over, i, wheel: k }; }
    }
  });
  if (!worst || first < 0) return null;
  const wo = worst as { over: number; i: number; wheel: keyof ReturnType<typeof wheels> };
  const cm = Math.round(wo.over * 100);
  const { c, fixedPct } = confidence(frames, first, wo.i);
  return { ruleId: 'SCURVE_BOUNDARY', timeSec: frames[first]!.t, measurement: `${cm} cm over the line (${WHEEL_NAME[wo.wheel]} wheel)`, confidence: c, measurements: [{ source: 'RTK GPS + surveyed track', valueCm: cm, quality: rtk(fixedPct), used: true }] };
}

/** Where the car finally stops in the parallel-parking zone, how far the nearest wheel is from the kerb. */
export function detectKerb(frames: Frame[], track: EdgeTrack, cfg: KitConfig, hz: number): Detection | null {
  const zone = zoneByName(track, track.kerb.zone);
  const kerb = parsePath(track.kerb.path)[0]!;
  const need = Math.round(hz * 1.5);
  let stop: number | null = null;
  for (let i = 0, run = 0; i < frames.length; i++) {
    if (inZone(zone, frames[i]!) && Math.abs(frames[i]!.v) < 0.5) { run++; if (run === need) stop = i - need + 1; } else run = 0;
  }
  if (stop === null) return null;
  const w = wheels(frames[stop]!, cfg.vehicle);
  const cm = Math.round(Math.min(...Object.values(w).map((p) => distToPolyline(p, kerb))) * 100);
  if (cm <= cfg.thresholds.kerbCm) return null;
  const { c, fixedPct } = confidence(frames, stop, stop + need);
  return { ruleId: 'KERB_DISTANCE', timeSec: frames[stop]!.t, measurement: `${cm} cm from the kerb`, confidence: c, measurements: [{ source: 'RTK GPS + surveyed kerb line', valueCm: cm, quality: rtk(fixedPct), used: true }] };
}

/** Rules this build can detect. Others in the server catalogue (e.g. MOVE_OFF_MIRROR) need camera AI and are not implemented. */
export const IMPLEMENTED_RULES = ['YARD_SPEED', 'HARSH_BRAKE', 'SLOPE_ROLLBACK', 'STALL', 'BAY_CORRECTIONS', 'SCURVE_BOUNDARY', 'KERB_DISTANCE'] as const;

/** Policy: at most one detection per rule per session (the worst or first event). The rule pack must define repeats before this changes. */
export function detectAll(frames: Frame[], track: EdgeTrack, cfg: KitConfig): Detection[] {
  const { thresholds: th, hz } = cfg;
  return [
    detectSpeed(frames, th, hz), detectHarshBrake(frames, th), detectRollback(frames, track, th), detectStall(frames, hz),
    detectBayCorrections(frames, track, th, hz), detectSCurve(frames, track, cfg), detectKerb(frames, track, cfg, hz),
  ].filter((d): d is Detection => d !== null).sort((a, b) => a.timeSec - b.timeSec);
}

/** Time ranges the car spent in each named zone (at least 3 s), for the replay timeline. */
export function phasesFromZones(frames: Frame[], track: EdgeTrack, hz: number): [number, number, string][] {
  const out: [number, number, string][] = [];
  for (const z of track.zones) {
    let start = -1;
    const close = (end: number) => { if (start >= 0 && (end - start + 1) / hz >= 3) out.push([round1(frames[start]!.t), round1(frames[end]!.t), z.name]); start = -1; };
    frames.forEach((f, i) => { if (inZone(z, f)) { if (start < 0) start = i; } else close(i - 1); });
    close(frames.length - 1);
  }
  return out.sort((a, b) => a[0] - b[0]);
}
