/** One scripted session: its simulated drive, what the cameras would have seen, and faults measured from that drive. */
import { T, type SessionSeed } from './data.js';
import { measure, rng, simulateDrive, type DriveFaults } from './drive.js';

export const PHASES: [number, number, string][] = [[0, 20, 'Moving off'], [20, 56, 'Slope start'], [56, 78, 'Straight'], [86, 116, 'Reverse'], [146, 190, 'Bay parking'], [214, 264, 'S-curve'], [279, 304, 'Parallel'], [304, 330, 'Signal'], [330, 345, 'Finish']];

/** Where the driver looked: L/R mirrors, SL/SR shoulder checks, C road ahead. */
const GAZE: [number, string][] = [[4, 'R'], [5, 'C'], [6, 'SR'], [18, 'C'], [28, 'C'], [44, 'R'], [52, 'C'], [76, 'C'], [88, 'SR'], [89, 'C'], [92, 'R'], [112, 'C'], [118, 'R'], [132, 'L'], [148, 'C'], [151, 'SR'], [152, 'L'], [158, 'L'], [162, 'R'], [170, 'C'], [182, 'R'], [188, 'SL'], [214, 'C'], [230, 'L'], [250, 'R'], [268, 'C'], [280, 'R'], [281, 'SR'], [287, 'L'], [293, 'C'], [318, 'L'], [323, 'R'], [324, 'SL'], [335, 'C']];

/** Values for the canonical session, which the appeal text quotes. Others vary around them. */
const QUOTED = { rollbackCm: 42, topSpeedKmh: 26, bayCorrections: 4, scurveOverCm: 18, kerbCm: 46 };

type Key = keyof typeof T;

function driveFaults(s: SessionSeed): DriveFaults {
  const r = rng(`${s.id}:limits`);
  const has = (k: Key) => s.faults.includes(k);
  const value = (name: keyof typeof QUOTED, lo: number, hi: number) => (s.id === 'S-0418' ? QUOTED[name] : Math.round(r(lo, hi)));
  return {
    rollbackCm: has('ROLLBACK') ? value('rollbackCm', 34, 58) : undefined,
    topSpeedKmh: has('SPEED') ? value('topSpeedKmh', 23, 29) : undefined,
    bayCorrections: has('BAY') ? value('bayCorrections', 4, 4) : undefined,
    scurveOverCm: has('SCURVE') ? value('scurveOverCm', 9, 31) : undefined,
    kerbCm: has('KERB') ? value('kerbCm', 43, 57) : undefined,
    harshBrake: has('HARSH'),
    stall: has('STALL'),
  };
}

export function driveFor(s: SessionSeed) {
  const telemetry = simulateDrive(s.id, driveFaults(s));
  const m = measure(telemetry);
  const r = rng(`${s.id}:observed`);
  const corrections = s.faults.includes('BAY') ? 4 : 0;

  const measured: Partial<Record<Key, { measurement: string; source?: string; cm?: [number, number] }>> = {
    ROLLBACK: { measurement: `${m.rollbackCm} cm back`, cm: [m.rollbackCm, m.rollbackCm - 2] },
    SPEED: { measurement: `${m.topSpeedKmh} km/h for about 6 s` },
    HARSH: { measurement: `Peak ${m.peakBrakeG.toFixed(2)} g` },
    BAY: { measurement: `${corrections} corrections` },
    SCURVE: { measurement: `${m.scurveOverCm} cm over the line`, source: `RTK GPS ${m.scurveOverCm} cm, right camera ${m.scurveOverCm - 2} cm (agree)`, cm: [m.scurveOverCm, m.scurveOverCm - 2] },
    KERB: { measurement: `${m.kerbCm} cm from the kerb`, cm: [m.kerbCm, m.kerbCm - 2] },
  };
  const faults = s.faults
    .map((k) => {
      const t = T[k]!, x = measured[k];
      if (!x) return t;
      return {
        ...t,
        measurement: x.measurement,
        source: x.source ?? t.source,
        // The first reading is RTK GPS, the second the camera.
        measurements: x.cm ? t.measurements.map((y, i) => (y.valueCm === undefined ? y : { ...y, valueCm: x.cm![i] })) : t.measurements.map((y) => (y.source === 'IMU' ? { ...y, quality: `peak ${m.peakBrakeG.toFixed(2)} g` } : y)),
      };
    })
    .sort((a, b) => a.timeSec - b.timeSec);

  const gaze = GAZE.map(([t, d]) => [Math.round((t + r(-0.4, 0.4)) * 10) / 10, d] as [number, string]);
  // S-0418's check at 5:00.6 is the one re-analysis found on the cabin camera.
  if (s.id === 'S-0418') gaze.push([300.6, 'R']);
  else if (!s.faults.includes('MIRROR')) gaze.push([Math.round(r(299.2, 300.7) * 10) / 10, 'R']);
  gaze.sort((a, b) => a[0] - b[0]);

  const positives: [number, string][] = [[1, 'Seatbelt fastened before the engine started'], [6, 'Full mirror and shoulder check before moving off']];
  if (!s.faults.includes('ROLLBACK')) positives.push([42, `Slope start held: ${m.rollbackCm} cm of roll`]);
  if (m.reverseDriftCm <= 40) positives.push([112, `Straight reverse kept within the corridor (largest drift ${m.reverseDriftCm} cm)`]);
  if (!s.faults.includes('BAY')) positives.push([186, 'Bay parking finished inside the bay']);
  if (!s.faults.includes('KERB')) positives.push([295, `Parked ${m.kerbCm} cm from the kerb`]);
  positives.push([313, `Stopped fully at the red light, ${m.stopLineM} m before the stop line`], [322, 'Waited for green and checked both sides before turning']);

  const segments = 522;
  const observations = {
    consent: { check: 'simulated', method: 'simulated' },
    phases: PHASES,
    gaze,
    identity: [1, 60, 120, 180, 240, 300, 340].map((t) => [t, Math.round(r(0.93, 0.99) * 100) / 100] as [number, number]),
    positives,
    integrity: { segmentsVerified: segments, segmentsTotal: segments, signaturesValid: 3, signaturesTotal: 3, clockOffsetMs: Math.round(r(2, 9)), tamperEvents: 0, rtkFixedPct: Math.round(r(98.4, 99.9) * 10) / 10, calibration: 'Passed, 07:42' },
  };
  return { telemetry, observations, faults };
}
