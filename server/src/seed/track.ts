/**
 * Mock "surveyed map" of the pilot yard. In production the map comes from an RTK survey and the samples from the
 * in-vehicle kit. Here the drives are simulated (see drive.ts).
 */
import { simulateDrive } from './drive.js';

export { DT, DURATION_SEC } from './drive.js';

/** A clean drive, used by the device simulator and tests. */
export const buildTelemetry = () => simulateDrive('simulated-kit');

const sx = (y: number) => 50 + 7 * Math.sin((Math.PI * (y - 16)) / 22);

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
