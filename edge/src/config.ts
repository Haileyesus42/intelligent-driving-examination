import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

const calibration = z.object({
  origin: z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }),
  xBearingDeg: z.number(),
  metersPerUnit: z.number().positive().default(1),
});

export const thresholdsSchema = z.object({
  speedLimitKmh: z.number().positive().default(20),
  /** Allowance for speed-sensor error before a speed fault is raised. */
  speedToleranceKmh: z.number().min(0).default(2),
  speedMinSeconds: z.number().positive().default(2),
  harshBrakeG: z.number().positive().default(0.3),
  rollbackCm: z.number().positive().default(30),
  bayCorrections: z.number().int().min(0).default(3),
  kerbCm: z.number().positive().default(40),
  /** Position noise margin for boundary rules. RTK is ~2 cm; below this margin the system does not claim a crossing. */
  boundaryNoiseCm: z.number().min(0).default(4),
});

const source = z.union([
  z.object({ kind: z.literal('tcp'), host: z.string(), port: z.number().int().min(1).max(65535) }),
  z.object({ kind: z.literal('serial'), path: z.string(), baud: z.number().int().positive().default(115200) }),
]);
const gpio = z.object({ path: z.string(), invert: z.boolean().default(false) });

/** Where the live sensors are. Absent in simulation. Every path here is a device file or network address on the kit. */
export const hardwareSchema = z.object({
  gnss: source,
  /** 'nmea': the receiver sends HDT. 'ubx': it sends NAV-RELPOSNED and the edge derives the heading. */
  heading: z.enum(['nmea', 'ubx']).default('nmea'),
  ubx: z.object({ offsetDeg: z.number().default(0), maxAccDeg: z.number().positive().default(1), baselineM: z.number().positive().default(1), baselineToleranceM: z.number().positive().default(0.05) }).default({ offsetDeg: 0, maxAccDeg: 1, baselineM: 1, baselineToleranceM: 0.05 }),
  /** RTCM correction stream from the yard base station, forwarded to the receiver. */
  corrections: z.object({ host: z.string(), port: z.number().int().min(1).max(65535) }).optional(),
  obd: source.optional(),
  reverseLamp: gpio.optional(),
  tamperSwitch: gpio.optional(),
  powerFail: gpio.optional(),
  cameras: z.array(z.object({ name: z.string().regex(/^[a-z0-9_-]{1,30}$/), url: z.string(), inputArgs: z.array(z.string()).optional(), codecArgs: z.array(z.string()).optional() })).max(8).default([]),
  video: z.object({ segmentSec: z.number().int().min(2).max(60).default(10), stallSec: z.number().positive().default(8) }).default({ segmentSec: 10, stallSec: 8 }),
  health: z.object({ intervalSec: z.number().positive().default(60), tempFile: z.string().optional(), batteryFile: z.string().optional(), batteryScale: z.number().positive().default(0.001) }).default({ intervalSec: 60, batteryScale: 0.001 }),
  /** Video goes only when this file says the network is unmetered (written by the network manager); mobile data carries metadata only. */
  unmeteredFile: z.string().optional(),
  /** Tablet interface served by the kit itself. Needs at least one operator; PINs are 6 to 12 digits and must be different. */
  operator: z.object({
    port: z.number().int().min(1).max(65535).default(8080), host: z.string().default('0.0.0.0'),
    operators: z.array(z.object({ id: z.string().regex(/^[a-z0-9._-]{2,30}$/), name: z.string().min(1).max(60), pin: z.string().regex(/^\d{6,12}$/, 'PIN must be 6 to 12 digits') })).min(1)
      .refine((a) => new Set(a.map((x) => x.pin)).size === a.length, 'Operator PINs must all be different'),
    centre: z.string().default('Pilot yard 1'), categories: z.array(z.string()).min(1).default(['Private car']),
    /** What the candidate reads and agrees to. Bump `version` whenever the text changes; the record stores the version and a hash of the exact text. */
    consent: z.object({
      version: z.string().min(1).max(40), text: z.string().min(20).max(1000),
      mode: z.enum(['candidate', 'operator']).default('candidate'),
      labels: z.object({ agree: z.string().max(60).default('I agree'), decline: z.string().max(60).default('I do not agree'), idPrompt: z.string().max(120).default('Type your ID digits to confirm') }).default({ agree: 'I agree', decline: 'I do not agree', idPrompt: 'Type your ID digits to confirm' }),
    }).default({ version: 'DRAFT-0', mode: 'candidate', text: 'DRAFT, NOT REVIEWED: This driving test is recorded on video and by GPS. The recording is used to assess your test and to review it if you appeal.', labels: { agree: 'I agree', decline: 'I do not agree', idPrompt: 'Type your ID digits to confirm' } }),
  }).optional(),
});
export type Hardware = z.infer<typeof hardwareSchema>;

export const kitConfigSchema = z.object({
  kit: z.string().regex(/^[KB]-\d{2,3}$/),
  deviceId: z.string().regex(/^dev-[0-9a-f]{8}$/).optional(),
  serverUrl: z.string().url(),
  keyFile: z.string().default('device.key'),
  outboxDir: z.string().default('outbox'),
  trackFile: z.string().default('track.json'),
  ruleSet: z.object({ id: z.string(), version: z.string() }).default({ id: 'ET-PRACTICAL-B', version: '2027.1' }),
  hz: z.number().positive().max(20).default(4),
  vehicle: z.object({
    wheelbase: z.number().positive().default(2.6),
    track: z.number().positive().default(1.55),
    /** Distance from the rear axle forward to the GNSS antenna. */
    antennaFromRearAxle: z.number().default(1.3),
  }).default({ wheelbase: 2.6, track: 1.55, antennaFromRearAxle: 1.3 }),
  calibration,
  hardware: hardwareSchema.optional(),
  thresholds: thresholdsSchema.default(thresholdsSchema.parse({})),
});
export type KitConfig = z.infer<typeof kitConfigSchema>;
export type Thresholds = z.infer<typeof thresholdsSchema>;

export function loadConfig(dir: string): KitConfig {
  const parsed = kitConfigSchema.safeParse(JSON.parse(readFileSync(join(dir, 'kit.json'), 'utf8')));
  if (!parsed.success) throw new Error(`kit.json is invalid: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  return parsed.data;
}
export const saveConfig = (dir: string, cfg: KitConfig): void => writeFileSync(join(dir, 'kit.json'), JSON.stringify(cfg, null, 2) + '\n');

/** The survey of the test yard: named zones and the lines the rules measure against. */
export const trackSchema = z.object({
  id: z.string(),
  zones: z.array(z.object({ name: z.string(), x: z.number(), y: z.number(), w: z.number(), h: z.number() })),
  sCurve: z.object({ path: z.string(), halfWidthM: z.number().positive(), zone: z.string() }),
  kerb: z.object({ path: z.string(), zone: z.string() }),
  bay: z.object({ zone: z.string() }),
  slope: z.object({ zone: z.string() }),
});
export type EdgeTrack = z.infer<typeof trackSchema>;
export const loadTrack = (dir: string, cfg: KitConfig): EdgeTrack => trackSchema.parse(JSON.parse(readFileSync(join(dir, cfg.trackFile), 'utf8')));
