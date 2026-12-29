import { readFileSync } from 'node:fs';
import { encodeGga, encodeHdt, encodeRmc } from './nmea.js';
import { encodeObdRpm, encodeObdSpeed } from './obd.js';
import { fromYard, yardHeadingToBearing, type Calibration } from './geo.js';
import { FrameBuilder, type RawFrame } from './pipeline.js';

export interface DriveFile { hz: number; samples: number[][] }
export const loadDrive = (path: URL | string): DriveFile => JSON.parse(readFileSync(path, 'utf8')) as DriveFile;

/** Deterministic pseudo-random numbers so simulated runs are repeatable. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());

export interface SimOptions {
  startMs?: number;
  seed?: number;
  /** Position noise, metres (1 sigma). RTK fixed is about 0.02. */
  noiseM?: number;
  /** Seconds into the test when a camera gets covered. */
  blockedCameraAt?: number;
  segmentSeconds?: number;
  /** Seconds (into the test) during which the engine is stopped, then restarted. */
  stallAt?: number;
}
export interface SimResult { frames: RawFrame[]; segments: Buffer[]; tamper: number; clockOffsetsMs: number[]; rejectedLines: number }

/**
 * Plays the scripted drive through the real input path: it writes the NMEA and OBD text a real kit would receive
 * and feeds it to the same FrameBuilder the production code uses. Nothing is passed around the parsers.
 */
export function simulateDrive(drive: DriveFile, cal: Calibration, hz: number, o: SimOptions = {}): SimResult {
  const rng = mulberry32(o.seed ?? 1);
  const start = o.startMs ?? Date.UTC(2027, 2, 15, 6, 0, 0);
  const noise = o.noiseM ?? 0.015;
  const hub = new FrameBuilder(cal);
  const frames: RawFrame[] = [], segments: Buffer[] = [], offsets: number[] = [];
  let tamper = 0;
  const segEvery = Math.round((o.segmentSeconds ?? 10) * hz);
  for (let i = 0; i < drive.samples.length; i++) {
    const [t, x, y, h, v] = drive.samples[i] as [number, number, number, number, number];
    const ts = start + Math.round(t * 1000);
    const arrive = ts + 4;
    const pos = fromYard(cal, { x: x + gauss(rng) * noise, y: y + gauss(rng) * noise });
    hub.onNmea(encodeGga(pos.lat, pos.lon, 4), arrive);
    hub.onNmea(encodeHdt(yardHeadingToBearing(cal, h)), arrive);
    hub.onNmea(encodeRmc(ts, Math.abs(v)), arrive);
    const stalled = o.stallAt !== undefined && t >= o.stallAt && t < o.stallAt + 2;
    hub.onObd(encodeObdSpeed(Math.abs(v)), arrive);
    hub.onObd(encodeObdRpm(stalled ? 0 : 800 + 55 * Math.abs(v)), arrive);
    // The reverse lamp is on when the car is moving backwards on purpose. The scripted rollback (about 40 s) has it off.
    hub.onReverseLamp(v < -0.5 && !(t > 40 && t < 41.6));
    offsets.push(arrive - ts);
    const f = hub.tick(ts);
    if (f) frames.push(f);
    if (i > 0 && i % segEvery === 0) segments.push(fakeSegment(segments.length, rng));
    if (o.blockedCameraAt !== undefined && t >= o.blockedCameraAt && tamper === 0) tamper = 1;
  }
  segments.push(fakeSegment(segments.length, rng));
  return { frames, segments, tamper, clockOffsetsMs: offsets, rejectedLines: hub.rejected };
}

/** Stand-in for a few seconds of encoded video. A real kit writes MP4 segments from its camera encoder. */
function fakeSegment(i: number, rng: () => number): Buffer {
  const b = Buffer.alloc(4096);
  for (let k = 0; k < b.length; k++) b[k] = (rng() * 256) | 0;
  b.write(`SIM-SEGMENT-${i}`, 0);
  return b;
}
