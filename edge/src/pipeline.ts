import { bearingToYardHeading, toYard, type Calibration } from './geo.js';
import { parseNmea, RTK_FIXED } from './nmea.js';
import { parseObd } from './obd.js';

/** One synchronised snapshot of every sensor, taken `hz` times a second. */
export interface RawFrame {
  /** Wall-clock time of the snapshot, ms. */
  ts: number;
  x: number; y: number;
  /** Direction the car points, yard degrees. */
  h: number;
  /** Speed magnitude, km/h. */
  speedKmh: number;
  rpm: number;
  /** Reverse lamp is on: the driver selected reverse. */
  reverse: boolean;
  /** GGA fix quality. 4 = RTK fixed. */
  quality: number;
  /** Seconds since the recording began. */
  t: number;
}

export interface Frame extends RawFrame {
  /** Signed speed from real motion along the heading (negative = moving backwards), smoothed. */
  v: number;
  /** Acceleration along the car, in g. */
  a: number;
  /** Direction of motion: 1 forward, -1 backward, 0 still. */
  dir: 1 | -1 | 0;
}

const STALE_MS = 1000;

/** Feeds on raw sensor lines as they arrive and emits one RawFrame per tick (zero-order hold, with staleness checks). */
export class FrameBuilder {
  private pos: { x: number; y: number; quality: number; at: number } | null = null;
  private heading: { h: number; at: number } | null = null;
  private gpsSpeed: { kmh: number; at: number } | null = null;
  private obdSpeed: { kmh: number; at: number } | null = null;
  private rpm: { v: number; at: number } | null = null;
  private reverse = false;
  private t0: number | null = null;
  rejected = 0;

  constructor(private cal: Calibration) {}

  onNmea(line: string, now: number): void {
    const m = parseNmea(line);
    if (!m) { this.rejected++; return; }
    if (m.type === 'GGA') {
      if (Number.isFinite(m.lat) && m.quality > 0) { const p = toYard(this.cal, m.lat, m.lon); this.pos = { x: p.x, y: p.y, quality: m.quality, at: now }; }
      else if (this.pos) this.pos = { ...this.pos, quality: 0, at: now };
    } else if (m.type === 'HDT') this.heading = { h: bearingToYardHeading(this.cal, m.headingDeg), at: now };
    else if (m.valid) this.gpsSpeed = { kmh: m.speedKmh, at: now };
  }
  /** A heading already known as degrees from true north (for example from a UBX relative-position message). */
  onTrueHeading(deg: number, now: number): void { this.heading = { h: bearingToYardHeading(this.cal, deg), at: now }; }
  onObd(line: string, now: number): void {
    const m = parseObd(line);
    if (!m) { this.rejected++; return; }
    if (m.pid === 'speed') this.obdSpeed = { kmh: m.kmh, at: now };
    else this.rpm = { v: m.rpm, at: now };
  }
  onReverseLamp(on: boolean): void { this.reverse = on; }

  /** Takes a snapshot. Returns null until the first position is known. Stale position counts as "no fix". */
  tick(now: number): RawFrame | null {
    if (!this.pos || !this.heading) return null;
    if (this.t0 === null) this.t0 = now;
    const fresh = (s: { at: number } | null) => !!s && now - s.at <= STALE_MS;
    const speed = fresh(this.obdSpeed) ? this.obdSpeed!.kmh : fresh(this.gpsSpeed) ? this.gpsSpeed!.kmh : 0;
    return {
      ts: now, t: (now - this.t0) / 1000,
      x: this.pos.x, y: this.pos.y, h: this.heading.h,
      speedKmh: speed, rpm: fresh(this.rpm) ? this.rpm!.v : 0,
      reverse: this.reverse,
      quality: fresh(this.pos) ? this.pos.quality : 0,
    };
  }
}

const movingAvg = (xs: number[], i: number, r: number): number => {
  let s = 0, c = 0;
  for (let j = i - r; j <= i + r; j++) if (xs[j] !== undefined) { s += xs[j]!; c++; }
  return s / c;
};

/**
 * Offline pass over a finished recording. Direction comes from real motion (position change along the heading, over a
 * centred 1 s window), so a car rolling backwards is seen as backwards whatever the speed sensor says.
 */
export function finalizeFrames(raw: RawFrame[], hz: number): Frame[] {
  const half = Math.max(1, Math.round(hz / 2));
  const win = (2 * half) / hz;
  const dirs = raw.map((f, i) => {
    const a = raw[Math.max(0, i - half)]!, b = raw[Math.min(raw.length - 1, i + half)]!;
    const span = (b.ts - a.ts) / 1000 || win;
    const hr = (f.h * Math.PI) / 180;
    const along = ((b.x - a.x) * Math.cos(hr) + (b.y - a.y) * Math.sin(hr)) / span;
    return Math.abs(along) < 0.1 ? 0 : along > 0 ? 1 : -1;
  }) as (1 | -1 | 0)[];
  const signed = raw.map((f, i) => (dirs[i] === 0 ? 0 : dirs[i]! * f.speedKmh));
  const smooth = signed.map((_, i) => movingAvg(signed, i, half));
  return raw.map((f, i) => {
    const prev = smooth[Math.max(0, i - 1)]!;
    return { ...f, dir: dirs[i]!, v: smooth[i]!, a: i === 0 ? 0 : (smooth[i]! - prev) / 3.6 / (1 / hz) / 9.81 };
  });
}

export const isRtkFixed = (f: { quality: number }): boolean => f.quality === RTK_FIXED;
