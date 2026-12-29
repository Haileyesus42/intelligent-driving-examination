/**
 * Simulates an in-vehicle kit: makes a keypair, registers it (as a manager), then uploads one signed session and its video segments.
 * Demo use only. It logs in with demo credentials from the environment.
 *
 *   npm run sim-device -- --base http://localhost:3000 --kit K-31
 *   env: MANAGER_USER (default manager), MANAGER_PASSWORD (default the demo password)
 */
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { buildTelemetry } from '../seed/track.js';

const arg = (n: string, d: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1]! : d; };
const base = arg('base', 'http://localhost:3000');
const kit = arg('kit', `K-${String(30 + Math.floor(Math.random() * 60))}`);
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

const { publicKey, privateKey } = generateKeyPairSync('ed25519');

async function main() {
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fetena' },
    body: JSON.stringify({ username: process.env.MANAGER_USER ?? 'manager', password: process.env.MANAGER_PASSWORD ?? 'Demo-Passw0rd!' }),
  });
  if (!login.ok) throw new Error(`manager login failed (${login.status})`);
  const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  const reg = await fetch(`${base}/api/devices`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fetena', cookie },
    body: JSON.stringify({ kit, publicKey: publicKey.export({ type: 'spki', format: 'pem' }) }),
  });
  const device = (await reg.json()) as { id: string; error?: { message: string } };
  if (!reg.ok) throw new Error(`register failed: ${device.error?.message}`);
  console.log(`registered ${kit} as ${device.id}`);

  const segments = [randomBytes(2048), randomBytes(2048), randomBytes(2048)];
  const clientRef = randomUUID();
  const body = Buffer.from(JSON.stringify({
    clientRef, startedAt: new Date().toISOString(), candidateName: 'Simulated Candidate', candidateRef: 'Fayda ••••SIM1', category: 'Private car', centre: 'Pilot yard 1',
    consent: { confirmedAt: new Date().toISOString(), wordingVersion: 'SIMULATION', wordingSha256: '0'.repeat(64), method: 'simulated' },
    ruleSet: { id: 'ET-PRACTICAL-B', version: '2027.1' }, trackId: 'yard-1', telemetry: buildTelemetry(),
    detections: [
      { ruleId: 'SLOPE_ROLLBACK', timeSec: 41, measurement: '38 cm back', confidence: 0.96, measurements: [{ source: 'RTK GPS', valueCm: 38, quality: 'RTK fixed', used: true }] },
      { ruleId: 'KERB_DISTANCE', timeSec: 294, measurement: '44 cm from the kerb', confidence: 0.94, measurements: [{ source: 'RTK GPS', valueCm: 44, quality: 'RTK fixed', used: true }] },
    ],
    observations: { phases: [[0, 20, 'Moving off'], [20, 56, 'Slope start']], gaze: [[4, 'R'], [5, 'C']], identity: [[1, 0.97]], positives: [[1, 'Seatbelt fastened before the engine started']] },
    integrity: { clockOffsetMs: 4, tamperEvents: 0, rtkFixedPct: 99.4, calibration: 'Passed (simulated)', segments: segments.map(sha) },
  }));

  const send = async (method: string, path: string, data: Buffer, type: string) => {
    const ts = String(Date.now());
    const signature = sign(null, Buffer.from(`${method}\n${path}\n${ts}\n${sha(data)}`), privateKey).toString('base64');
    return fetch(`${base}${path}`, { method, body: new Uint8Array(data), headers: { 'content-type': type, 'x-device-id': device.id, 'x-timestamp': ts, 'x-signature': signature } });
  };
  const up = await send('POST', '/api/ingest/sessions', body, 'application/json');
  const result = (await up.json()) as { sessionId?: string; state?: string; score?: number; error?: { message: string } };
  if (!up.ok) throw new Error(`upload failed: ${result.error?.message}`);
  console.log(`uploaded session ${result.sessionId}: ${result.state}, score ${result.score}`);
  for (let i = 0; i < segments.length; i++) {
    const r = await send('PUT', `/api/ingest/sessions/${clientRef}/segments/${i}`, segments[i]!, 'application/octet-stream');
    console.log(`segment ${i}: ${r.status} ${JSON.stringify(await r.json())}`);
  }
  // A health report with two problems, so the Devices page has something to flag.
  const h = await send('POST', '/api/ingest/health', Buffer.from(JSON.stringify({
    softwareVersion: '0.2.0', uptimeSec: 5400, recording: false, diskFreeGb: 412, diskTotalGb: 476, camerasUp: 5, camerasTotal: 6, queued: 0,
    batteryV: 11.5, tempC: 52, rtkFixedPct: 99.4, network: 'unmetered', rulePackVersion: 1,
  })), 'application/json');
  console.log(`health: ${h.status}`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
