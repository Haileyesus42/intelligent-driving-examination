/**
 * Simulated test drives over the mock yard. This is NOT recorded data: it is a motion model, so that each session's
 * path, speed and braking are physically plausible and agree with the faults recorded against it.
 * Times of the manoeuvres are fixed; how each candidate performs them varies by session and by fault.
 */
export const DURATION_SEC = 345;
export const DT = 0.25;

/** What went wrong on this drive. Anything left out was done within the limit. */
export interface DriveFaults {
  rollbackCm?: number;
  topSpeedKmh?: number;
  harshBrake?: boolean;
  stall?: boolean;
  bayCorrections?: number;
  scurveOverCm?: number;
  kerbCm?: number;
}

type Pt = [number, number];
const LANE_HALF = 2.2;
const WHEEL_HALF = 0.8;

/** Deterministic noise per session, so every environment sees the same data. */
export function rng(seed: string): (lo: number, hi: number) => number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (lo, hi) => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return lo + (((h ^= h >>> 16) >>> 0) / 4294967296) * (hi - lo);
  };
}

const smooth = (u: number) => { const x = Math.max(0, Math.min(1, u)); return x * x * (3 - 2 * x); };

// ---- geometry: a path is a dense polyline, measured by distance along it
const line = (a: Pt, b: Pt): Pt[] => sample((u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
const arc = (c: Pt, r: number, fromDeg: number, toDeg: number): Pt[] =>
  sample((u) => { const a = ((fromDeg + (toDeg - fromDeg) * u) * Math.PI) / 180; return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]; });
/** A lane change: y eases from one value to the other while x moves steadily. */
const shift = (a: Pt, b: Pt): Pt[] => sample((u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * smooth(u)]);
function sample(f: (u: number) => Pt, n = 120): Pt[] {
  return Array.from({ length: n + 1 }, (_, i) => f(i / n));
}
const sCurveX = (y: number) => 50 + 7 * Math.sin((Math.PI * (y - 16)) / 22) * smooth((y - 16) / 4) * smooth((60 - y) / 4);
const sCurve = (): Pt[] => sample((u) => { const y = 16.5 + 43.5 * u; return [sCurveX(y), y]; }, 440);

class Path {
  readonly s: number[] = [0];
  constructor(readonly p: Pt[]) {
    for (let i = 1; i < p.length; i++) this.s.push(this.s[i - 1]! + Math.hypot(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]));
  }
  get length() { return this.s[this.s.length - 1]!; }
  /** Position and direction of travel (degrees) at a distance along the path. */
  at(d: number): [number, number, number] {
    d = Math.max(0, Math.min(this.length, d));
    let lo = 0, hi = this.s.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.s[m]! <= d) lo = m; else hi = m; }
    const a = this.p[lo]!, b = this.p[hi]!, span = this.s[hi]! - this.s[lo]!;
    const u = span ? (d - this.s[lo]!) / span : 0;
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI];
  }
}
const path = (...parts: Pt[][]) => new Path(parts.flatMap((p, i) => (i ? p.slice(1) : p)));

// ---- motion: one leg runs from standstill to standstill along a path
interface Leg {
  from: number;
  to: number;
  path: Path;
  reverse?: boolean;
  /** Seconds taken to pull away and to stop. */
  up?: number;
  down?: number;
  /** A spell at a different speed, in km/h. */
  boost?: { from: number; to: number; kmh: number };
  /** The engine stops at this time and is restarted. */
  stallAt?: number;
}

const STEP = 0.01;
/** Distance travelled at each 10 ms of the leg. */
function profile(leg: Leg): number[] {
  const n = Math.round((leg.to - leg.from) / STEP);
  const up = leg.up ?? 3, down = leg.down ?? 3.5;
  const base: number[] = [], fixed: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = leg.from + (i + 0.5) * STEP;
    const ramp = smooth((t - leg.from) / up) * smooth((leg.to - t) / down);
    const b = leg.boost ? smooth((t - leg.boost.from) / 3) * smooth((leg.boost.to - t) / 3) : 0;
    const stall = leg.stallAt === undefined ? 1 : 1 - smooth((t - leg.stallAt + 2.6) / 2.6) * smooth((leg.stallAt + 5.5 - t) / 3);
    base.push(ramp * (1 - b) * stall);
    fixed.push(b * ((leg.boost?.kmh ?? 0) / 3.6));
  }
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0) * STEP;
  const cruise = (leg.path.length - sum(fixed)) / sum(base);
  const s = [0];
  for (let i = 0; i < n; i++) s.push(s[i]! + (base[i]! * cruise + fixed[i]!) * STEP);
  return s;
}

function route(seed: string, f: DriveFaults): Leg[] {
  const r = rng(`${seed}:route`);
  const slopeX = 52 + r(-0.6, 0.6);
  const rollback = (f.rollbackCm ?? r(2, 11)) / 100;
  const kerbY = 70.5 - (f.kerbCm ?? r(16, 31)) / 100;
  const stopX = 19.3 + r(-0.2, 0.3);
  const legs: Leg[] = [
    { from: 8, to: 30 + r(-1, 1), path: path(line([14, 88], [slopeX, 88])) },
    { from: 40, to: 41.5, path: path(line([slopeX, 88], [slopeX - rollback, 88])), reverse: true, up: 0.6, down: 0.6 },
    { from: 42, to: 78, path: path(line([slopeX - rollback, 88], [133, 88]), arc([133, 81], 7, 90, 0), line([140, 81], [140, 40])),
      boost: f.topSpeedKmh ? { from: 56.5, to: 66, kmh: f.topSpeedKmh } : undefined },
    { from: 90, to: 110, path: path(line([140, 40], [140 + r(-0.3, 0.3), 62])), reverse: true },
  ];
  const rx = legs[3]!.path.at(99)[0];
  legs.push({ from: 113, to: 148, path: path(shift([rx, 62], [140, 52]), line([140, 52], [140, 19]), arc([133, 19], 7, 0, -90), line([133, 12], [82, 12])), stallAt: f.stall ? 118 : undefined });

  // Bay: reverse in on a quarter circle, then any corrections (a short pull forward and back again).
  const bay = path(arc([82, 18], 6, -90, 0), line([88, 18], [88 + r(-0.12, 0.12), 19.6]));
  legs.push({ from: 152, to: 163, path: bay, reverse: true });
  const corrections = f.bayCorrections ?? Math.floor(r(0, 2.99));
  const end = bay.at(bay.length);
  for (let i = 0; i < corrections; i++) {
    const t = 164 + i * 5;
    const out = line([end[0], end[1]], [end[0], end[1] - 1.3]);
    legs.push({ from: t, to: t + 2.2, path: path(out), up: 0.8, down: 0.8 });
    legs.push({ from: t + 2.5, to: t + 4.7, path: path(out.slice().reverse()), reverse: true, up: 0.8, down: 0.8 });
  }

  const x = end[0];
  legs.push({ from: 188, to: 201.5, path: path(line([x, end[1]], [88, 18]), arc([82, 18], 6, 0, -90), line([82, 12], [70, 12])), down: f.harshBrake ? 0.85 : 3.5 });
  legs.push({ from: 214, to: 280, path: path(line([70, 12], [54.5, 12]), arc([54.5, 16.5], 4.5, -90, -180), sCurve(), line([50, 60], [50, 61.5]), arc([45.5, 61.5], 4.5, 0, 90), line([45.5, 66], [17.5, 66])), boost: { from: 254, to: 279, kmh: 11 } });
  legs.push({ from: 282, to: 292.5, path: path(shift([17.5, 66], [27 + r(-0.4, 0.4), kerbY])), reverse: true });
  const px = legs[legs.length - 1]!.path.at(99)[0];
  legs.push({ from: 301, to: 309, path: path(shift([px, kerbY], [stopX, 66])), up: 2, down: 2.5 });
  legs.push({ from: 322, to: 338, path: path(line([stopX, 66], [16, 66]), arc([16, 70], 4, -90, -180), line([12, 70], [12, 84])) });
  return legs;
}

/** Rows of [t, x, y, heading deg, speed km/h (negative = reversing), acceleration g]. */
export function simulateDrive(seed: string, f: DriveFaults = {}): { dt: number; samples: number[][] } {
  const legs = route(seed, f).map((leg) => ({ ...leg, s: profile(leg) }));
  const r = rng(`${seed}:wander`);
  const phase = r(0, 6.28), amp = r(0.04, 0.14);

  // Where the car is at t = 251 s, to put a boundary crossing there.
  const curve = legs.find((l) => l.from === 214)!;
  const sFault = curve.s[Math.round((251 - 214) / STEP)]!;

  const rows: number[][] = [];
  let heading = 0, last = 0;
  let pos: Pt = [14, 88];
  for (let i = 0; i <= Math.round(DURATION_SEC / DT); i++) {
    const t = i * DT;
    const leg = legs.find((l) => t >= l.from && t <= l.to);
    let v = 0;
    const done = legs.filter((l) => l.to < t).pop();
    if (leg) {
      const k = Math.min(leg.s.length - 2, Math.round((t - leg.from) / STEP));
      const d = leg.s[k]!;
      v = ((leg.s[k + 1]! - d) / STEP) * 3.6 * (leg.reverse ? -1 : 1);
      let [x, y, dir] = leg.path.at(d);
      heading = dir + (leg.reverse ? 180 : 0);
      if (leg === curve) {
        const a = (dir * Math.PI) / 180;
        // Positive is to the driver's right.
        const wander = amp * Math.sin(d / 5 + phase) * smooth(d / 6) * smooth((leg.path.length - d) / 6);
        const over = f.scurveOverCm ? (LANE_HALF - WHEEL_HALF + f.scurveOverCm / 100) * Math.exp(-(((d - sFault) / 3) ** 2)) : 0;
        const off = over > 0.05 ? Math.max(over, wander) : wander;
        x += -Math.sin(a) * off;
        y += Math.cos(a) * off;
      }
      pos = [x, y];
    } else if (done) {
      const [x, y, dir] = done.path.at(done.path.length);
      pos = [x, y];
      heading = dir + (done.reverse ? 180 : 0);
    }
    const g = i ? (v - last) / 3.6 / DT / 9.81 : 0;
    last = v;
    const h = ((((heading + 180) % 360) + 360) % 360) - 180;
    rows.push([t, round(pos[0], 2), round(pos[1], 2), round(h, 1), round(v, 1), round(g, 3)]);
  }
  return { dt: DT, samples: rows };
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

/** How far (cm) the outer wheel went past the S-curve edge; 0 if it stayed inside. */
export function scurveOverrunCm(samples: number[][]): number {
  let worst = 0;
  for (const s of samples) {
    if (s[0]! < 214 || s[0]! > 270 || s[2]! < 18 || s[2]! > 58) continue;
    let d = Infinity;
    for (let y = s[2]! - 4; y <= s[2]! + 4; y += 0.05) d = Math.min(d, Math.hypot(sCurveX(y) - s[1]!, y - s[2]!));
    worst = Math.max(worst, d + WHEEL_HALF - LANE_HALF);
  }
  return Math.max(0, Math.round(worst * 100));
}

export interface DriveMeasures { rollbackCm: number; topSpeedKmh: number; peakBrakeG: number; scurveOverCm: number; kerbCm: number; reverseDriftCm: number; stopLineM: number }

/** Reads the limits back off a drive, so fault text is measured from the data rather than typed in. */
export function measure({ samples }: { samples: number[][] }): DriveMeasures {
  const between = (a: number, b: number) => samples.filter((s) => s[0]! >= a && s[0]! <= b);
  const slope = between(39.5, 41.5);
  const braking = samples.filter((s) => (s[4]! >= 0 ? -s[5]! : s[5]!) > 0).map((s) => Math.abs(s[5]!));
  return {
    rollbackCm: Math.round((Math.max(...slope.map((s) => s[1]!)) - Math.min(...slope.map((s) => s[1]!))) * 100),
    topSpeedKmh: Math.round(Math.max(...samples.map((s) => Math.abs(s[4]!)))),
    peakBrakeG: Math.max(...braking),
    scurveOverCm: scurveOverrunCm(samples),
    kerbCm: Math.round((70.5 - between(295, 300)[0]![2]!) * 100),
    reverseDriftCm: Math.round(Math.max(...between(90, 110).map((s) => Math.abs(s[1]! - 140))) * 100),
    stopLineM: Math.round((between(312, 320)[0]![1]! - 2 - 16.2) * 10) / 10,
  };
}
