/**
 * Mock "surveyed map" of the pilot yard and a scripted test drive over it.
 * In production the map comes from an RTK survey and the samples from the in-vehicle kit.
 * Here both are generated deterministically so every environment sees the same data.
 */

// [t seconds, x, y, easeIn, easeOut]: a script of waypoints for the drive.
type Way = [number, number, number, 0 | 1, 0 | 1];

const sx = (y: number) => 50 + 7 * Math.sin((Math.PI * (y - 16)) / 22);

const A: Way[] = [[0,14,88,1,0],[8,14,88,1,0],[20,40,88,1,0],[30,52,88,1,0],[40,52,88,1,0],[41.5,51.58,88,1,1],[55,64,88,0,0],[64.5,132,88,0,0],[68.5,140,81,0,0],[78,140,40,1,0],[90,140,40,1,0],[110,140,62,1,1],[114,140,62,1,0],[124,140,30,0,0],[130,139,16,0,0],[134,132,12,0,0],[150,80,12,1,0],[156,85,12.5,0,1],[160,87.6,15,0,1],[164,88,19,1,1],[168,88,17.6,1,0],[172,88.1,19.8,1,1],[175,88.1,18.8,1,0],[178,88,19.6,1,1],[186,88,19.6,1,0],[190,88,15.5,0,0],[193,86.5,13,0,0],[197,82,12,0,0],[212,54,12,0,0],[216,50,15,0,0]];
const Sc: Way[] = [];
for (let y = 16; y <= 60; y += 1) Sc.push([218 + (y - 16), sx(y) - 1.75 * Math.exp(-(((y - 49) / 2.5) ** 2)), y, 0, 0]);
const B: Way[] = [[265,50,63.5,0,0],[268,47,66,0,0],[278,26,66,0,0],[282,20,66,1,0],[286,23.5,66.6,0,1],[289,26,68.6,0,1],[292,28.2,70,0,1],[294,27.5,70.04,1,0],[300,27.5,70.04,1,0],[304,22,66.6,0,0],[309,19.5,66,1,0],[322,19.5,66,1,0],[326,14,67.5,0,0],[329,12,72,0,0],[338,12,84,1,0],[345,12,84,1,0]];
const K: Way[] = [...A, ...Sc, ...B];

export const DURATION_SEC = 345;
export const DT = 0.25;

function pos(t: number): [number, number, number] {
  t = Math.max(0, Math.min(DURATION_SEC, t));
  let i = 0;
  while (i < K.length - 2 && K[i + 1]![0] <= t) i++;
  const a = K[i]!, b = K[i + 1]!;
  const d = b[0] - a[0];
  const u = Math.min(1, Math.max(0, d > 0 ? (t - a[0]) / d : 1));
  const e = a[3] && b[3] ? u * u * (3 - 2 * u) : a[3] ? u * u : b[3] ? 1 - (1 - u) ** 2 : u;
  return [a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e, b[4]];
}

/** Rows of [t, x, y, heading deg, speed km/h (negative = reversing), acceleration g]. */
export function buildTelemetry(): { dt: number; samples: number[][] } {
  const n = Math.round(DURATION_SEC / DT) + 1;
  const raw: { t: number; x: number; y: number; h: number; v: number }[] = [];
  let heading = 0;
  for (let i = 0; i < n; i++) {
    const t = i * DT;
    const p = pos(t), p1 = pos(t - 0.25), p2 = pos(t + 0.25);
    const dx = p2[0] - p1[0], dy = p2[1] - p1[1], dd = Math.hypot(dx, dy);
    if (dd > 0.005) heading = (Math.atan2(dy, dx) * 180) / Math.PI + (p[2] ? 180 : 0);
    raw.push({ t, x: p[0], y: p[1], h: heading, v: (dd / 0.5) * 3.6 * (p[2] ? -1 : 1) });
  }
  const smooth = raw.map((_, i) => {
    let s = 0, c = 0;
    for (let j = i - 4; j <= i + 4; j++) if (raw[j]) { s += raw[j]!.v; c++; }
    return s / c;
  });
  const samples = raw.map((r, i) => {
    const a = i ? (smooth[i]! - smooth[i - 1]!) / 3.6 / DT / 9.81 : 0;
    return [r.t, round(r.x, 2), round(r.y, 2), round(r.h, 1), round(smooth[i]!, 1), round(a, 3)];
  });
  return { dt: DT, samples };
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

export function buildTrack() {
  let sd = 'M50 12V16';
  for (let y = 16; y <= 60; y += 1) sd += `L${sx(y).toFixed(2)} ${y}`;
  sd += 'V66';
  const cones: [number, number, number][] = [];
  for (let y = 36; y <= 66; y += 6) cones.push([138.4, y, 0.5], [141.6, y, 0.5]);
  for (const x of [84.1, 91.9]) for (const y of [15.5, 22]) cones.push([x, y, 0.45]);
  return {
    id: 'yard-1',
    version: 'v3',
    viewBox: [2, 2, 148, 96] as [number, number, number, number],
    roads: [
      { d: 'M12 88H140V12H12Z', width: 7, cap: 'butt', join: 'round' },
      { d: 'M12 66H50', width: 6, cap: 'square', join: 'miter' },
      { d: sd, width: 4.4, cap: 'square', join: 'miter' },
    ],
    hatch: { x: 44, y: 84.5, w: 18, h: 7 },
    lines: [
      { d: 'M138.4 36V66M141.6 36V66', width: 0.18, kind: 'paint' },
      { d: 'M84.1 15.5V22M86.7 15.5V22M89.3 15.5V22M91.9 15.5V22M84.1 22H91.9', width: 0.18, kind: 'paint' },
      { d: 'M23 69V71.4M31 69V71.4', width: 0.18, kind: 'paint' },
      { d: 'M20 71.6H34', width: 0.45, kind: 'kerb' },
      { d: 'M16.2 63V69', width: 0.4, kind: 'paint' },
      { d: 'M17 84.5V91.5', width: 0.3, kind: 'paint' },
    ],
    cones,
    signal: { x: 17.6, y: 61.2 },
    labels: [
      { text: 'Start / finish', x: 18, y: 82 },
      { text: 'Slope start', x: 46, y: 82 },
      { text: 'Straight reverse', x: 136, y: 52, anchor: 'end' },
      { text: 'Bay parking', x: 88, y: 26.5, anchor: 'middle' },
      { text: 'S-curve', x: 60, y: 40 },
      { text: 'Parallel parking', x: 22, y: 76 },
      { text: 'Signal', x: 20, y: 59.6 },
    ],
    /** Signal phases by test time: [from, to, state] */
    signalPhases: [[0, 293, 'green'], [293, 296, 'amber'], [296, 321, 'red'], [321, 400, 'green']],
  };
}

export type Track = ReturnType<typeof buildTrack>;
