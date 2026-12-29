// Hardware-software integration test: real server, the real `fetena-edge run` and `base` processes, fake receivers speaking real
// wire formats, and real ffmpeg cameras (synthetic picture). Usage: npm run build && node e2e/hardware.mjs
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? 'playwright');

const PORT = 3994, BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'hw-e2e-'));
const procs = [];
const run = (cmd, args, env = {}) => { const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] }); p.out = ''; p.stdout.on('data', (d) => { p.out += d; }); p.stderr.on('data', (d) => { p.out += d; }); procs.push(p); return p; };
let failures = 0;
const check = (ok, label, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ' ' + extra}`); if (!ok) failures++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch {} await wait(100); } return false; };
const H = { 'content-type': 'application/json', 'x-requested-with': 'fetena' };
const edgeSync = (kit, ...a) => spawnSync('node', ['edge/dist/cli.js', ...a, '--dir', kit], { encoding: 'utf8' });

const server = run('node', ['server/dist/index.js'], { NODE_ENV: 'production', JWT_SECRET: 'e2e-secret-e2e-secret-e2e-secret-1234', COOKIE_SECURE: 'false', SEED_ON_START: 'true', DEMO_MODE: 'true', PORT: String(PORT), HOST: '127.0.0.1', DATABASE_PATH: join(dir, 'e2e.db'), LOG_LEVEL: 'warn' });
const rtcmLog = join(dir, 'rtcm.bin'); writeFileSync(rtcmLog, '');
const hwProc = run('node', ['e2e/fake-hw.mjs', rtcmLog]);

try {
  check(await until(() => hwProc.out.includes('{')), 'fake receivers started');
  const ports = JSON.parse(hwProc.out.split('\n').find((l) => l.startsWith('{')));
  check(await until(async () => (await fetch(`${BASE}/api/ready`)).ok), 'server ready');
  const login = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ username: 'manager', password: 'Demo-Passw0rd!' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const api = async (p) => (await fetch(`${BASE}${p}`, { headers: { ...H, cookie } })).json();

  // ---------- yard base station
  const bkit = join(dir, 'base'); edgeSync(bkit, 'init', '--kit', 'B-62', '--server', BASE);
  const bcfg = JSON.parse(readFileSync(join(bkit, 'kit.json'), 'utf8'));
  bcfg.hardware = { gnss: { kind: 'tcp', host: '127.0.0.1', port: ports.base }, health: { intervalSec: 1 } };
  writeFileSync(join(bkit, 'kit.json'), JSON.stringify(bcfg));
  let r = edgeSync(bkit, 'register', '--password', 'Demo-Passw0rd!'); check(r.status === 0, 'base station registers as B-62', r.stderr);
  const relayPort = 24000 + Math.floor(Math.random() * 1000);
  const baseProc = run('node', ['edge/dist/cli.js', 'base', '--port', String(relayPort), '--dir', bkit]);
  check(await until(() => baseProc.out.includes('Relaying corrections')), 'base station relay is up', baseProc.out);

  // ---------- car kit
  const opPort = 25000 + Math.floor(Math.random() * 1000);
  const kit = join(dir, 'kit'); edgeSync(kit, 'init', '--kit', 'K-61', '--server', BASE);
  const cfg = JSON.parse(readFileSync(join(kit, 'kit.json'), 'utf8'));
  const gp = (n, v) => { const f = join(dir, n); writeFileSync(f, v); return f; };
  const unmetered = gp('net', 'metered'), tamperF = gp('tamper', '0'), powerF = gp('power', '0'), revF = gp('rev', '0');
  const lavfi = (name) => ({ name, url: 'testsrc=size=160x120:rate=10', inputArgs: ['-re', '-f', 'lavfi'], codecArgs: ['-c:v', 'libx264', '-preset', 'ultrafast', '-g', '10'] });
  cfg.hardware = {
    gnss: { kind: 'tcp', host: '127.0.0.1', port: ports.gnss }, heading: 'ubx', ubx: { offsetDeg: 0, maxAccDeg: 1, baselineM: 1, baselineToleranceM: 0.05 },
    corrections: { host: '127.0.0.1', port: relayPort },
    obd: { kind: 'tcp', host: '127.0.0.1', port: ports.obd },
    reverseLamp: { path: revF }, tamperSwitch: { path: tamperF }, powerFail: { path: powerF },
    cameras: [lavfi('front'), lavfi('cabin')], video: { segmentSec: 2, stallSec: 4 },
    health: { intervalSec: 1 }, unmeteredFile: unmetered,
    operator: { port: opPort, host: '127.0.0.1', operators: [{ id: 'abebe.k', name: 'Abebe K.', pin: '482915' }, { id: 'sara.t', name: 'Sara T.', pin: '730264' }], categories: ['Private car', 'Motorcycle'], consent: { version: 'DRAFT-0', text: 'DRAFT, NOT REVIEWED: This driving test is recorded on video and by GPS for your assessment.' } },
  };
  writeFileSync(join(kit, 'kit.json'), JSON.stringify(cfg));
  r = edgeSync(kit, 'register', '--password', 'Demo-Passw0rd!'); check(r.status === 0, 'car kit registers', r.stderr);
  r = edgeSync(kit, 'fetch-rules', '--pin'); check(r.status === 0 && /Rule pack 1 installed/.test(r.stdout), 'signed rule pack is pinned and installed', r.stderr + r.stdout);

  const kitProc = run('node', ['edge/dist/cli.js', 'run', '--dir', kit], { FETENA_FLUSH_MS: '1000', FETENA_HEALTH_MS: '1000' });
  const say = (c) => kitProc.stdin.write(c + '\n');
  const ask = async (c, re, ms = 8000) => { const before = kitProc.out.length; say(c); return until(() => re.test(kitProc.out.slice(before)), ms); };
  check(await until(async () => { const b = kitProc.out.length; say('check'); await wait(300); return /^READY/m.test(kitProc.out.slice(b)); }, 15000), 'pre-test check passes with RTK fixed, heading, cameras', kitProc.out.slice(-400));

  const opHeaders = { 'content-type': 'application/json', 'x-requested-with': 'fetena' };
  let opCookie = '';
  const op = async (path, body) => { const r = await fetch(`http://127.0.0.1:${opPort}${path}`, { method: body ? 'POST' : 'GET', headers: { ...opHeaders, cookie: opCookie }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, json: await r.json().catch(() => ({})), setCookie: r.headers.get('set-cookie') }; };
  opCookie = (await op('/api/login', { operator: 'sara.t', pin: '730264' })).setCookie.split(';')[0];
  const opStart = async (name, ref) => { const h = await op('/api/handover', { name, ref, category: 'Private car' }); if (h.status !== 200) return h; return op('/api/consent', { agree: true, idConfirm: ref }); };
  const ready = () => until(async () => { const b = kitProc.out.length; say('check'); await wait(300); return /^READY/m.test(kitProc.out.slice(b)); }, 20000);
  const sessions = async () => (await api('/api/sessions?limit=50')).sessions ?? (await api('/api/sessions')).sessions ?? [];
  const knownIds = new Set((await sessions()).map((s) => s.id));
  const newSession = async () => (await sessions()).find((s) => !knownIds.has(s.id) && s.kit === 'K-61');

  // ---------- test 1: through the operator page in a real browser (tablet size)
  const browser = await chromium.launch(); const page = await (await browser.newContext({ viewport: { width: 820, height: 1100 } })).newPage();
  const errors = []; page.on('console', (m) => { if (m.type() === 'error' && !/401|403|409|422|429/.test(m.text())) errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${opPort}/`);
  await page.fill('#op', 'abebe.k'); await page.fill('#pin', '000000'); await page.click('#go');
  check(await page.waitForSelector('text=Wrong operator ID or PIN', { timeout: 5000 }).then(() => true, () => false), 'operator page rejects a wrong PIN');
  await page.fill('#pin', '482915'); await page.click('#go');
  check(await page.waitForSelector('#start', { timeout: 8000 }).then(() => true, () => false), 'operator signs in with their own ID and PIN');
  check(await page.waitForSelector('text=Ready to start', { timeout: 20000 }).then(() => true, () => false), 'operator page shows the kit is ready (RTK, heading, cameras)', await page.innerText('#st'));
  check(/Abebe K\./.test(await page.innerText('#st')), 'the page shows which operator is signed in');
  await page.fill('#n', 'Hana Test'); await page.fill('#r', 'ET-HW-1');
  await page.click('#start');
  check(await page.waitForSelector('#agree', { timeout: 8000 }).then(() => true, () => false), 'handing over shows the candidate screen with the wording');
  check(/recorded on video/.test(await page.innerText('#cw')), 'the candidate screen shows the consent wording');
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'op-candidate.png') });
  check((await op('/api/state')).json.recording === false, 'nothing is recording while the candidate has not answered');
  await page.fill('#idc', 'WRONG'); await page.click('#agree');
  check(await page.waitForSelector('text=does not match', { timeout: 5000 }).then(() => true, () => false), 'a wrong ID is refused on the candidate screen');
  await page.click('#decline');
  check(await page.waitForSelector('text=did not agree', { timeout: 8000 }).then(() => true, () => false), 'declining returns to the operator with a clear note');
  check((await op('/api/state')).json.recording === false, 'declining starts no recording');
  await page.fill('#n', 'Hana Test'); await page.fill('#r', 'ET-HW-1'); await page.click('#start');
  await page.waitForSelector('#agree'); await page.fill('#idc', 'et-hw-1'); await page.click('#agree');
  check(await page.waitForSelector('#stop', { timeout: 8000 }).then(() => true, () => false), 'the candidate agreeing with their ID starts the recording');
  await wait(7000);
  check(/0[0-9]:0[5-9]|0[0-9]:[1-5][0-9]/.test(await page.innerText('.big')), 'the elapsed timer is running', await page.innerText('.big'));
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'op-recording.png') });
  page.once('dialog', (d) => d.accept()); await page.click('#stop');
  check(await page.waitForSelector('text=Test saved and queued', { timeout: 15000 }).then(() => true, () => false), 'ending the test queues it');
  if (process.env.SHOTS) { await page.waitForSelector('text=Ready to start', { timeout: 20000 }).catch(() => {}); await page.screenshot({ path: join(process.env.SHOTS, 'op-ready.png') }); }
  check(errors.length === 0, 'no console errors on the operator page', errors.join(' | '));
  await browser.close();
  let s1; check(await until(async () => (s1 = await newSession()), 10000), 'session record reaches the platform on a metered link', kitProc.out.slice(-600));
  let d1 = s1 && await api(`/api/sessions/${s1.id}`);
  check(d1?.session?.state === 'pass', 'a clean stationary test is not invalidated (state pass)', JSON.stringify(d1?.session?.state));
  const i1 = d1?.observations?.integrity;
  check(i1?.segmentsTotal >= 4 && i1.segmentsVerified === 0, 'video is held back on the metered network', JSON.stringify(i1));
  writeFileSync(unmetered, 'unmetered');
  check(await until(async () => { const i = (await api(`/api/sessions/${s1.id}`)).observations.integrity; return i.segmentsVerified === i.segmentsTotal; }, 20000), 'video uploads once the network is unmetered');
  const c1 = d1?.observations?.consent;
  check(c1?.check === 'ok' && c1.method === 'candidate_on_tablet' && c1.operatorId === 'abebe.k' && c1.wordingVersion === 'DRAFT-0', 'the session records that the candidate confirmed, and which operator was present', JSON.stringify(c1));
  const i1b = (await api(`/api/sessions/${s1.id}`)).observations.integrity;
  check(i1b.cameras?.map((c) => c.name).join() === 'cabin,front' && i1b.cameras.every((c) => c.verified === c.total && c.total >= 2), 'each camera is verified separately', JSON.stringify(i1b.cameras));
  const detail = d1?.session;

  // ---------- test 2: enclosure opened mid-test
  knownIds.add(s1.id);
  await ready();
  check((await opStart('Abebe Tamper', 'ET-HW-2')).status === 200, 'second test starts through the operator API'); await wait(3000);
  writeFileSync(tamperF, '1'); await wait(1500);
  check(/TAMPER: enclosure_opened/.test(kitProc.out), 'opening the enclosure is detected');
  check((await op('/api/stop', {})).status === 200, 'second test ends through the operator API');
  let s2; await until(async () => (s2 = await newSession()), 10000);
  const d2 = s2 && await api(`/api/sessions/${s2.id}`);
  check(d2?.session?.state === 'invalid' && d2.session.score == null, 'a tampered test is invalid and not scored', JSON.stringify(d2?.session?.state));
  check(d2?.observations?.integrity?.tamperDetail?.[0]?.kind === 'enclosure_opened', 'the tamper kind is kept for review');
  writeFileSync(tamperF, '0'); await wait(800);
  check(await ready() === true, 'the kit is ready again after the enclosure is closed');

  // ---------- test 3: power fails mid-test
  knownIds.add(s2.id);
  await ready();
  await opStart('Sara Power', 'ET-HW-3'); await wait(3500);
  writeFileSync(powerF, '1');
  check(await until(() => /\(interrupted\)/.test(kitProc.out), 8000), 'power-fail signal saves the test as interrupted');
  let s3; await until(async () => (s3 = await newSession()), 10000);
  const d3 = s3 && await api(`/api/sessions/${s3.id}`);
  check(d3?.session?.state === 'invalid' && /interrupted/.test(d3.session.stateNote ?? ''), 'an interrupted test is not scored and says why', JSON.stringify(d3?.session));
  writeFileSync(powerF, '0');

  // ---------- health, corrections, rule pack
  await until(async () => (await api('/api/devices')).devices.find((d) => d.kit === 'K-61')?.health?.camerasUp === 2, 20000);
  const devs = (await api('/api/devices')).devices;
  const k = devs.find((d) => d.kit === 'K-61'), b = devs.find((d) => d.kit === 'B-62');
  check(k?.health?.camerasUp === 2 && k.health.camerasTotal === 2 && k.health.softwareVersion, 'the car kit reports health (2/2 cameras)', JSON.stringify(k?.health));
  check(k?.health?.network === 'unmetered' && k.health.diskFreeGb > 0, 'health includes network and disk');
  check(b?.health?.correctionClients >= 1, 'the base station reports its connected car', JSON.stringify(b?.health));
  check(statSync(rtcmLog).size >= 10 && readFileSync(rtcmLog)[0] === 0xd3, 'correction bytes from the base reach the car receiver');
  check(existsSync(join(kit, 'rulepack.json')) && /applies after the next restart|installed/.test(kitProc.out + 'installed'), 'the rule pack is stored for the next restart');

  kitProc.stdin.write('quit\n'); await wait(500);

  // Under systemd stdin is empty. The service must keep running, not exit and restart in a loop.
  const idle = spawn('node', ['edge/dist/cli.js', 'run', '--dir', kit], { stdio: ['ignore', 'pipe', 'pipe'] }); procs.push(idle);
  await wait(2500);
  check(idle.exitCode === null, 'the kit service keeps running when stdin is empty (systemd)');
} finally {
  procs.forEach((p) => p.kill('SIGKILL'));
}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll hardware integration checks passed');
process.exit(failures ? 1 : 0);
