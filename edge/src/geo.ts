/** Maps GNSS latitude/longitude into the yard's own x/y frame (metres, x right, y down on the survey map). */
export interface Calibration {
  origin: { lat: number; lon: number };
  /** Compass bearing (degrees clockwise from north) of the yard's +x axis. */
  xBearingDeg: number;
  metersPerUnit: number;
}
export interface Pt { x: number; y: number }

const A = 6378137;
const E2 = 0.00669437999014;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

function radii(latDeg: number): { m: number; n: number } {
  const s = Math.sin(rad(latDeg));
  const w = 1 - E2 * s * s;
  return { n: A / Math.sqrt(w), m: (A * (1 - E2)) / Math.pow(w, 1.5) };
}

export function toYard(c: Calibration, lat: number, lon: number): Pt {
  const { m, n } = radii(c.origin.lat);
  const north = rad(lat - c.origin.lat) * m;
  const east = rad(lon - c.origin.lon) * n * Math.cos(rad(c.origin.lat));
  const b = rad(c.xBearingDeg);
  return { x: (east * Math.sin(b) + north * Math.cos(b)) / c.metersPerUnit, y: (east * Math.cos(b) - north * Math.sin(b)) / c.metersPerUnit };
}

export function fromYard(c: Calibration, p: Pt): { lat: number; lon: number } {
  const { m, n } = radii(c.origin.lat);
  const b = rad(c.xBearingDeg);
  const east = (p.x * Math.sin(b) + p.y * Math.cos(b)) * c.metersPerUnit;
  const north = (p.x * Math.cos(b) - p.y * Math.sin(b)) * c.metersPerUnit;
  return { lat: c.origin.lat + deg(north / m), lon: c.origin.lon + deg(east / (n * Math.cos(rad(c.origin.lat)))) };
}

/** Yard heading (degrees, atan2(dy, dx) convention) from a compass bearing, and back. */
export const bearingToYardHeading = (c: Calibration, bearing: number): number => norm180(bearing - c.xBearingDeg);
export const yardHeadingToBearing = (c: Calibration, h: number): number => (((h + c.xBearingDeg) % 360) + 360) % 360;
export const norm180 = (a: number): number => ((((a + 180) % 360) + 360) % 360) - 180;

/** Parses absolute SVG-style paths (M L H V Z) into polylines. Enough for the yard survey map. */
export function parsePath(d: string): Pt[][] {
  const tok = d.match(/[A-Za-z]|-?\d*\.?\d+/g) ?? [];
  const lines: Pt[][] = [];
  let cur: Pt[] = [];
  let cmd = '', x = 0, y = 0, i = 0;
  const num = () => Number(tok[i++]);
  while (i < tok.length) {
    const t = tok[i]!;
    if (/[A-Za-z]/.test(t)) { cmd = t.toUpperCase(); i++; if (!'MLHVZ'.includes(cmd)) throw new Error(`unsupported path command "${t}"`); if (cmd === 'Z') { if (cur[0]) cur.push({ ...cur[0] }); continue; } }
    if (cmd === 'M') { x = num(); y = num(); cur = [{ x, y }]; lines.push(cur); cmd = 'L'; }
    else if (cmd === 'L') { x = num(); y = num(); cur.push({ x, y }); }
    else if (cmd === 'H') { x = num(); cur.push({ x, y }); }
    else if (cmd === 'V') { y = num(); cur.push({ x, y }); }
    else throw new Error(`unsupported path command near "${t}"`);
  }
  return lines;
}

export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const u = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + u * dx), p.y - (a.y + u * dy));
}
export function distToPolyline(p: Pt, pts: Pt[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) best = Math.min(best, distToSegment(p, pts[i]!, pts[i + 1]!));
  return best;
}
