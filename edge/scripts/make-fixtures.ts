// Regenerates fixtures from the server's mock yard and scripted drive. Run: npm run make-fixtures -w edge
import { writeFileSync } from 'node:fs';
import { buildTelemetry, buildTrack } from '../../server/src/seed/track.js';

const track = buildTrack();
const edgeTrack = {
  id: track.id,
  zones: [
    { name: 'Slope start', x: 44, y: 82, w: 18, h: 10 },
    { name: 'Straight reverse', x: 134, y: 34, w: 12, h: 34 },
    { name: 'Bay parking', x: 78, y: 8, w: 22, h: 20 },
    { name: 'S-curve', x: 41, y: 20, w: 18, h: 44 },
    { name: 'Parallel parking', x: 14, y: 67.5, w: 26, h: 7 },
  ],
  sCurve: { path: track.roads[2]!.d, halfWidthM: track.roads[2]!.width / 2, zone: 'S-curve' },
  kerb: { path: track.lines.find((l) => l.kind === 'kerb')!.d, zone: 'Parallel parking' },
  bay: { zone: 'Bay parking' },
  slope: { zone: 'Slope start' },
};
writeFileSync(new URL('../fixtures/yard-1.json', import.meta.url), JSON.stringify(edgeTrack, null, 1) + '\n');

const tel = buildTelemetry();
writeFileSync(new URL('../fixtures/drive.json', import.meta.url), JSON.stringify({ hz: 4, note: 'Scripted mock drive: [t, x, y, heading, signed speed km/h]', samples: tel.samples.map((s) => [s[0], s[1], s[2], s[3], s[4]]) }));
console.log('fixtures written');
