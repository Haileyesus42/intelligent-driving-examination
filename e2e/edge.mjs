// Edge integration test: real server + real edge CLI. Covers register, record, an outage mid-upload, recovery, and a blocked camera.
// Usage: npm run build && npm run e2e:edge
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 3995, BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'edge-e2e-'));
const kit = join(dir, 'kit');
const server = spawn('node', ['server/dist/index.js'], {
  env: { ...process.env, NODE_ENV: 'production', JWT_SECRET: 'e2e-secret-e2e-secret-e2e-secret-1234', COOKIE_SECURE: 'false', SEED_ON_START: 'true', DEMO_MODE: 'true', PORT: String(PORT), HOST: '127.0.0.1', DATABASE_PATH: join(dir, 'e2e.db'), LOG_LEVEL: 'warn' },
  stdio: ['ignore', 'inherit', 'inherit'],
});
let failures = 0;
const check = (ok, label, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ' ' + extra}`); if (!ok) failures++; };
const edge = (...a) => spawnSync('node', ['edge/dist/cli.js', ...a, '--dir', kit], { encoding: 'utf8' });
const H = { 'content-type': 'application/json', 'x-requested-with': 'fetena' };

try {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${BASE}/api/ready`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }
  const login = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ username: 'manager', password: 'Demo-Passw0rd!' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const api = async (p) => (await fetch(`${BASE}${p}`, { headers: { ...H, cookie } })).json();

  let r = edge('init', '--kit', 'K-41', '--server', BASE);
  check(r.status === 0 && /BEGIN PUBLIC KEY/.test(r.stdout), 'init creates a key and prints the public key', r.stderr);

  r = edge('upload');
  check(r.status !== 0 && /not registered/.test(r.stderr), 'an unregistered kit cannot upload');

  r = edge('register', '--password', 'Demo-Passw0rd!');
  check(r.status === 0 && /Registered K-41/.test(r.stdout), 'register adds the kit to the platform', r.stderr);

  r = edge('simulate');
  check(r.status === 0 && /Detected \d+: .*SLOPE_ROLLBACK.*YARD_SPEED/.test(r.stdout), 'simulate records a drive and detects faults on the device', r.stdout + r.stderr);
  console.log('      ' + r.stdout.split('\n').filter(Boolean).join('\n      '));

  // Outage: point the kit at a dead port. The test must stay safely queued.
  const cfgPath = join(kit, 'kit.json');
  const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
  writeFileSync(cfgPath, JSON.stringify({ ...cfg, serverUrl: 'http://127.0.0.1:1' }));
  r = edge('upload');
  check(r.status === 1 && /network down/.test(r.stdout), 'upload fails cleanly when offline');
  r = edge('status');
  check(/pending/.test(r.stdout) && /not sent/.test(r.stdout), 'the test is still queued after the outage', r.stdout);

  // A key file other users can read must be refused.
  chmodSync(join(kit, 'device.key'), 0o644);
  r = edge('upload');
  check(r.status !== 0 && /readable by other users/.test(r.stderr), 'a world-readable device key is refused');
  chmodSync(join(kit, 'device.key'), 0o600);

  // Backoff means an immediate retry is skipped, so clear the wait to test recovery.
  const ob = join(kit, 'outbox');
  const refDir = readFileSync(join(kit, 'outbox', '..', 'kit.json'), 'utf8') && (await import('node:fs')).readdirSync(ob)[0];
  const sp = join(ob, refDir, 'state.json');
  writeFileSync(sp, JSON.stringify({ ...JSON.parse(readFileSync(sp, 'utf8')), nextAttemptAt: 0 }));
  writeFileSync(cfgPath, JSON.stringify(cfg));
  r = edge('upload');
  check(r.status === 0 && /uploaded 1 \(S-\d+\)/.test(r.stdout), 'queued test uploads once the network is back', r.stdout + r.stderr);
  const sessionId = /S-\d+/.exec(r.stdout)[0];

  const { sessions } = await api('/api/sessions');
  const s = sessions.find((x) => x.id === sessionId);
  check(s && s.kit === 'K-41' && (s.state === 'pass' || s.state === 'fail') && typeof s.score === 'number', `server scored ${sessionId} from the device's detections`, JSON.stringify(s));
  const d = await api(`/api/sessions/${sessionId}`);
  const rules = d.faults.map((f) => f.ruleId);
  check(rules.includes('SLOPE_ROLLBACK') && rules.includes('YARD_SPEED'), `faults on the server: ${rules.join(', ')}`);
  check(d.telemetry.samples.length === 1381, 'full telemetry arrived');
  check(d.observations.integrity.segmentsVerified === d.observations.integrity.segmentsTotal && d.observations.integrity.segmentsTotal > 30, `all ${d.observations.integrity.segmentsTotal} video segments verified by hash`);
  check(d.faults.every((f) => f.points > 0 && f.title), 'points and titles come from server rules');
  console.log(`      score ${d.result.total}, ${d.result.passed ? 'pass' : 'fail'}`);

  r = edge('upload');
  check(r.status === 0 && /uploaded 0/.test(r.stdout), 'a second upload run sends nothing (idempotent)');

  // A covered camera makes the session invalid with no automatic score.
  r = edge('simulate', '--blocked-camera');
  r = edge('upload');
  const all = (await api('/api/sessions')).sessions;
  const bad = all.find((x) => x.kit === 'K-41' && x.state === 'invalid');
  check(r.status === 0 && bad && bad.score === null, 'a tamper event produces an invalid, unscored session', r.stdout);

  const aud = await (await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ username: 'auditor', password: 'Demo-Passw0rd!' }) })).headers.get('set-cookie').split(';')[0];
  const v = await (await fetch(`${BASE}/api/audit/verify`, { headers: { ...H, cookie: aud } })).json();
  check(v.ok, `audit chain intact after device activity (${v.count} events)`);
} catch (e) {
  console.error(e); failures++;
} finally {
  server.kill('SIGTERM');
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll edge checks passed');
process.exit(failures ? 1 : 0);
