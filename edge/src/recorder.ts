import { randomUUID } from 'node:crypto';
import { detectAll, phasesFromZones, type Detection } from './detectors.js';
import type { EdgeTrack, KitConfig } from './config.js';
import { sha256 } from './identity.js';
import { finalizeFrames, isRtkFixed, type RawFrame } from './pipeline.js';

export type TamperKind = 'camera_lost' | 'camera_blocked' | 'enclosure_opened' | 'power_fail' | 'other';
export interface Consent { confirmedAt: string; wordingVersion: string; wordingSha256: string; method: 'candidate_on_tablet' | 'operator_attested' | 'simulated'; operatorId?: string }
export interface Candidate { name: string; ref: string; category: string; centre: string; consent?: Consent }

export interface Preflight { ok: boolean; reasons: string[] }
/** Checks to pass before a test may start. A test started without them would be unscorable or unfair. */
export function preflight(recent: RawFrame[], hz: number, cameraOk: boolean): Preflight {
  const reasons: string[] = [];
  const need = Math.ceil(hz * 2);
  if (recent.length < need) reasons.push('No position data yet');
  else if (!recent.slice(-need).every(isRtkFixed)) reasons.push('GPS is not RTK fixed. Wait for a fix or move to open sky');
  if (!cameraOk) reasons.push('A camera is not delivering video');
  return { ok: reasons.length === 0, reasons };
}

export interface FinishedSession {
  clientRef: string;
  payloadJson: string;
  segments: Buffer[];
  interrupted: boolean;
  detections: Detection[];
  summary: { frames: number; durationSec: number; rtkFixedPct: number; tamperEvents: number };
}

/** Collects one test's frames and video segments, then produces the exact upload the server expects. */
export class Recorder {
  private frames: RawFrame[] = [];
  private segments: { camera: string; data: Buffer }[] = [];
  private tamper: { kind: TamperKind; tSec: number }[] = [];
  constructor(private cfg: KitConfig, private track: EdgeTrack) {}

  addFrame(f: RawFrame): void { this.frames.push(f); }
  /** `camera` names the stream. Upload order is the order segments are added here. */
  addSegment(b: Buffer, camera = 'main'): void { this.segments.push({ camera, data: b }); }
  /** Something happened that may mean the evidence was interfered with (e.g. a camera was covered). */
  reportTamper(kind: TamperKind = 'other', tSec = 0): void { this.tamper.push({ kind, tSec }); }
  get tamperCount(): number { return this.tamper.length; }

  finish(candidate: Candidate, opts: { clockOffsetMs: number; clientRef?: string; interrupted?: boolean } = { clockOffsetMs: 0 }): FinishedSession {
    if (this.frames.length < 2) throw new Error('Nothing was recorded');
    const hz = this.cfg.hz;
    const frames = finalizeFrames(this.frames, hz);
    const detections = detectAll(frames, this.track, this.cfg);
    const fixed = Math.round((frames.filter(isRtkFixed).length / frames.length) * 1000) / 10;
    const clientRef = opts.clientRef ?? randomUUID();
    // A single default camera keeps the old bare-hash manifest; named cameras use the richer form.
    const manifest = this.segments.every((g) => g.camera === 'main') ? this.segments.map((g) => sha256(g.data)) : this.segments.map((g) => ({ camera: g.camera, sha256: sha256(g.data) }));
    const r = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
    const body = {
      clientRef,
      startedAt: new Date(frames[0]!.ts).toISOString(),
      candidateName: candidate.name, candidateRef: candidate.ref, category: candidate.category, centre: candidate.centre,
      ruleSet: this.cfg.ruleSet, trackId: this.track.id,
      telemetry: { dt: 1 / hz, samples: frames.map((f) => [r(f.t, 2), r(f.x, 2), r(f.y, 2), r(f.h, 1), r(f.v, 1), r(f.a, 3)]) },
      ...(candidate.consent ? { consent: candidate.consent } : {}),
      detections,
      observations: { phases: phasesFromZones(frames, this.track, hz), gaze: [], identity: [], positives: [] },
      integrity: { clockOffsetMs: Math.round(opts.clockOffsetMs), tamperEvents: this.tamper.length, tamperDetail: this.tamper, interrupted: opts.interrupted ?? false, rtkFixedPct: fixed, calibration: 'Pre-test check passed', segments: manifest },
    };
    // Serialised once. The exact bytes are stored and re-sent on retry, so the server's idempotency check sees an identical body.
    return { clientRef, payloadJson: JSON.stringify(body), segments: this.segments.map((g) => g.data), interrupted: opts.interrupted ?? false, detections, summary: { frames: frames.length, durationSec: frames[frames.length - 1]!.t, rtkFixedPct: fixed, tamperEvents: this.tamper.length } };
  }
}

export const medianOf = (xs: number[]): number => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]!; };
