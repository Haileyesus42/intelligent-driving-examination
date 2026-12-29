import type { Fault } from '@fetena/shared';
import { z } from 'zod';

const finite = z.number().finite();
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const text = (max: number) => z.string().trim().min(1).max(max);

const measurement = z.object({
  source: text(80),
  valueCm: finite.optional(),
  quality: text(120),
  used: z.boolean(),
});

/** A fault the device's edge software believes it saw. The device says what and when; the server decides what it is worth. */
export const detection = z.object({
  ruleId: text(60),
  timeSec: finite.min(0),
  measurement: text(160),
  source: text(160).optional(),
  confidence: finite.min(0).max(1),
  measurements: z.array(measurement).min(1).max(8),
});

export const ingestBody = z.object({
  /** Chosen by the device (a UUID). Makes the upload safe to retry. */
  clientRef: z.string().uuid(),
  startedAt: z.string().datetime(),
  candidateName: text(120),
  candidateRef: text(60),
  category: text(40),
  centre: text(80),
  ruleSet: z.object({ id: text(60), version: text(20) }),
  trackId: text(40),
  telemetry: z.object({
    dt: finite.min(0.05).max(2),
    samples: z.array(z.tuple([finite, finite, finite, finite, finite, finite])).min(2).max(20000),
  }),
  /**
   * Evidence that the candidate was told about recording and agreed. Built by the kit when the operator confirms, and covered by
   * the device signature. Optional only so older kits still upload; a session without it is flagged, never silently accepted.
   */
  consent: z.object({
    confirmedAt: z.string().datetime(),
    wordingVersion: z.string().trim().min(1).max(40),
    wordingSha256: hash,
    method: z.enum(['candidate_on_tablet', 'operator_attested', 'simulated']),
    /** Which operator was present. Kit-local id, not a platform account. */
    operatorId: z.string().regex(/^[a-z0-9._-]{2,30}$/).optional(),
  }).optional(),
  detections: z.array(detection).max(200),
  observations: z
    .object({
      phases: z.array(z.tuple([finite, finite, text(40)])).max(40).default([]),
      gaze: z.array(z.union([z.tuple([finite, text(4)]), z.tuple([finite, text(4), finite])])).max(2000).default([]),
      identity: z.array(z.tuple([finite, finite.min(0).max(1)])).max(500).default([]),
      positives: z.array(z.tuple([finite, text(200)])).max(40).default([]),
    })
    .default({ phases: [], gaze: [], identity: [], positives: [] }),
  integrity: z.object({
    clockOffsetMs: finite,
    tamperEvents: z.number().int().min(0),
    rtkFixedPct: finite.min(0).max(100),
    calibration: text(120),
    /**
     * Every video segment, in upload order. A bare hash means the single default camera; an object names the camera.
     * The segments themselves are uploaded separately and checked against these hashes.
     */
    segments: z.array(z.union([hash, z.object({ camera: z.string().regex(/^[a-z0-9_-]{1,30}$/), sha256: hash })])).max(5000),
    /** What the kit noticed about interference, for the audit trail. Counted by tamperEvents. */
    tamperDetail: z.array(z.object({ kind: z.enum(['camera_lost', 'camera_blocked', 'enclosure_opened', 'power_fail', 'other']), tSec: finite.min(0) })).max(100).default([]),
    /** The test ended early (for example power loss). It is not scored. */
    interrupted: z.boolean().default(false),
  }),
});
export type IngestBody = z.infer<typeof ingestBody>;

export type FaultTemplate = Omit<Fault, 'id' | 'status'>;

/** Builds scored faults from detections using the server's rule catalogue. Unknown rules are an error, never ignored. */
export function buildFaults(detections: IngestBody['detections'], catalogue: Record<string, FaultTemplate>): Fault[] {
  const unknown = detections.filter((d) => !catalogue[d.ruleId]).map((d) => d.ruleId);
  if (unknown.length) throw new Error(`unknown rule: ${[...new Set(unknown)].join(', ')}`);
  return [...detections]
    .sort((a, b) => a.timeSec - b.timeSec)
    .map((d, i) => {
      const t = catalogue[d.ruleId]!;
      return { ...t, id: i + 1, status: 'confirmed' as const, timeSec: d.timeSec, measurement: d.measurement, confidence: d.confidence, source: d.source ?? t.source, measurements: d.measurements };
    });
}

/** Normalises the segment manifest to camera + hash pairs. */
export const manifest = (segs: IngestBody['integrity']['segments']): { camera: string; sha256: string }[] =>
  segs.map((s) => (typeof s === 'string' ? { camera: 'main', sha256: s } : s));

export type ConsentCheck = 'ok' | 'missing' | 'simulated' | 'timing';
/** The consent must have been given before the test began (a minute of clock difference is allowed) and not absurdly long before. */
export function checkConsent(c: IngestBody['consent'], startedAtIso: string): ConsentCheck {
  if (!c) return 'missing';
  if (c.method === 'simulated') return 'simulated';
  const gap = Date.parse(startedAtIso) - Date.parse(c.confirmedAt);
  return gap >= -60_000 && gap <= 3 * 3600_000 ? 'ok' : 'timing';
}
