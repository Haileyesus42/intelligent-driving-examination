#!/usr/bin/env node
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { kitConfigSchema, loadConfig, loadTrack, saveConfig } from './config.js';
import { loadOrCreateIdentity } from './identity.js';
import { createPrivateKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Outbox } from './outbox.js';
import { medianOf, preflight, Recorder } from './recorder.js';
import { loadDrive, simulateDrive } from './sim.js';
import { Uploader } from './uploader.js';
import { startBaseStation, startKitService } from './service.js';
import { acceptPack, pinKey } from './rules.js';
import { createInterface } from 'node:readline';

const FIXTURES = new URL('../fixtures/', import.meta.url);
const args = process.argv.slice(2);
const cmd = args[0];
const opt = (n: string, d?: string): string | undefined => { const i = args.indexOf(`--${n}`); return i > 0 ? args[i + 1] : d; };
const flag = (n: string): boolean => args.includes(`--${n}`);
const dir = resolve(opt('dir', './kit')!);

const usage = `fetena-edge <command> [--dir ./kit]

  init      --kit K-07 --server https://host      create the kit folder, device key and config
  register  --manager NAME --password PW          register this kit's public key (demo convenience; normally a manager does this)
  simulate  [--blocked-camera] [--stall]          play the scripted drive through the real sensor pipeline into the outbox
  upload    [--watch]                             send queued tests (all steps are safe to repeat)
  status                                          show queued tests
  run                                             live kit: read the real sensors, record tests, upload in the background
                                                  commands on stdin: check | stop | status | quit (tests start from the operator page)
  base      [--port 2101]                         yard base station: relay RTCM corrections, report health
  fetch-rules [--pin]                             download the signed rule pack (--pin trusts the server's key, once, on a trusted network)`;

async function main(): Promise<void> {
  switch (cmd) {
    case 'init': {
      const kit = opt('kit'), server = opt('server');
      if (!kit || !server) throw new Error('init needs --kit and --server');
      mkdirSync(dir, { recursive: true });
      if (existsSync(join(dir, 'kit.json'))) throw new Error(`${dir}/kit.json already exists`);
      const cfg = kitConfigSchema.parse({ kit, serverUrl: server, calibration: { origin: { lat: 9.0054, lon: 38.7636 }, xBearingDeg: 63, metersPerUnit: 1 } });
      saveConfig(dir, cfg);
      copyFileSync(new URL('yard-1.json', FIXTURES), join(dir, cfg.trackFile));
      const { identity, created } = loadOrCreateIdentity(join(dir, cfg.keyFile));
      console.log(`${created ? 'Created' : 'Found'} device key. Public key:\n\n${identity.publicKeyPem}`);
      console.log(`Edit ${join(dir, 'kit.json')}: set the surveyed calibration (origin, xBearingDeg) for your yard.\nThen have a manager register the key above (POST /api/devices), or run: register`);
      return;
    }
    case 'register': {
      const cfg = loadConfig(dir);
      const { identity } = loadOrCreateIdentity(join(dir, cfg.keyFile));
      const base = cfg.serverUrl.replace(/\/$/, '');
      const hdr = { 'content-type': 'application/json', 'x-requested-with': 'fetena' };
      const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: hdr, body: JSON.stringify({ username: opt('manager', 'manager'), password: opt('password') ?? process.env.MANAGER_PASSWORD ?? '' }) });
      if (!login.ok) throw new Error(`manager sign-in failed (${login.status})`);
      const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
      const reg = await fetch(`${base}/api/devices`, { method: 'POST', headers: { ...hdr, cookie }, body: JSON.stringify({ kit: cfg.kit, publicKey: identity.publicKeyPem }) });
      const body = (await reg.json()) as { id?: string; error?: { message: string } };
      if (!reg.ok || !body.id) throw new Error(`registration failed: ${body.error?.message ?? reg.status}`);
      saveConfig(dir, { ...cfg, deviceId: body.id });
      console.log(`Registered ${cfg.kit} as ${body.id}`);
      return;
    }
    case 'simulate': {
      const cfg = loadConfig(dir), track = loadTrack(dir, cfg);
      const sim = simulateDrive(loadDrive(new URL('drive.json', FIXTURES)), cfg.calibration, cfg.hz, {
        startMs: Date.now() - 6 * 60_000, ...(flag('blocked-camera') ? { blockedCameraAt: 130 } : {}), ...(flag('stall') ? { stallAt: 100 } : {}),
      });
      const pre = preflight(sim.frames.slice(0, 12), cfg.hz, true);
      if (!pre.ok) throw new Error(`Pre-test check failed: ${pre.reasons.join('; ')}`);
      const rec = new Recorder(cfg, track);
      sim.frames.forEach((f) => rec.addFrame(f));
      sim.segments.forEach((s) => rec.addSegment(s));
      for (let i = 0; i < sim.tamper; i++) rec.reportTamper();
      const fin = rec.finish({ name: opt('name', 'Simulated Candidate')!, ref: 'Fayda ••••SIM2', category: 'Private car', centre: 'Pilot yard 1', consent: { confirmedAt: new Date().toISOString(), wordingVersion: 'SIMULATION', wordingSha256: '0'.repeat(64), method: 'simulated' } }, { clockOffsetMs: medianOf(sim.clockOffsetsMs) });
      new Outbox(join(dir, cfg.outboxDir)).enqueue(fin.clientRef, fin.payloadJson, fin.segments);
      console.log(`Recorded ${fin.summary.frames} frames (${Math.round(fin.summary.durationSec)} s), RTK fixed ${fin.summary.rtkFixedPct}%, ${fin.segments.length} video segments, tamper events ${fin.summary.tamperEvents}`);
      console.log(`Detected ${fin.detections.length}: ${fin.detections.map((d) => `${d.ruleId} (${d.measurement})`).join('; ') || 'none'}`);
      console.log(`Queued ${fin.clientRef}`);
      return;
    }
    case 'upload': {
      const cfg = loadConfig(dir);
      if (!cfg.deviceId) throw new Error('This kit is not registered yet (no deviceId in kit.json). Run: register');
      loadOrCreateIdentity(join(dir, cfg.keyFile)); // refuses a key file other users can read
      const up = new Uploader({ serverUrl: cfg.serverUrl, deviceId: cfg.deviceId, key: createPrivateKey(readFileSync(join(dir, cfg.keyFile))), outbox: new Outbox(join(dir, cfg.outboxDir)), log: (m) => console.log(m) });
      do {
        const r = await up.flush();
        console.log(`uploaded ${r.uploaded.length}${r.uploaded.length ? ` (${r.uploaded.join(', ')})` : ''}, waiting ${r.pending}, rejected ${r.rejected}${r.networkDown ? ', network down' : ''}`);
        if (!flag('watch')) { process.exitCode = r.pending || r.rejected ? 1 : 0; return; }
        await new Promise((res) => setTimeout(res, 15_000));
      } while (true);
    }
    case 'status': {
      const cfg = loadConfig(dir);
      for (const e of new Outbox(join(dir, cfg.outboxDir)).list()) console.log(`${e.clientRef}  ${e.status}  session ${e.sessionSent ? e.serverSessionId : 'not sent'}  segments ${e.segmentsSent.length}/${e.segmentCount}  attempts ${e.attempts}${e.lastError ? `  last error: ${e.lastError}` : ''}`);
      return;
    }
    case 'run': {
      const ms = (n: string, d: number) => Number(process.env[n] ?? d);
      const svc = startKitService(dir, console.log, { flushMs: ms('FETENA_FLUSH_MS', 15_000), healthMs: ms('FETENA_HEALTH_MS', 0), rulesMs: 3_600_000 });
      const rl = createInterface({ input: process.stdin });
      const shutdown = async (code: number) => { await svc.stop(); process.exit(code); };
      process.on('SIGTERM', () => void shutdown(0)); process.on('SIGINT', () => void shutdown(0));
      console.log('Kit running. Commands: check | stop | status | quit. Tests start from the operator page.');
      for await (const line of rl) {
        const [c, ...rest] = line.trim().split(/\s+/);
        try {
          if (c === 'check') { const r = svc.kit.check(); console.log(r.ok ? 'READY' : `NOT READY: ${r.reasons.join('; ')}`); }
          else if (c === 'start') console.log('Start tests from the operator page: it records the candidate consent. The console cannot start a test.');
          else if (c === 'stop') console.log(`Queued ${await svc.finishAndQueue(false)}`);
          else if (c === 'status') console.log(`recording ${svc.kit.recording}, cameras ${svc.kit.camerasUp}/${svc.kit.camerasTotal}, RTK fixed ${svc.kit.rtkFixedPct ?? 'n/a'}%, queued ${svc.outbox.list().filter((e) => e.status === 'pending').length}`);
          else if (c === 'quit') await shutdown(0);
        } catch (e) { console.log(`error: ${e instanceof Error ? e.message : e}`); }
      }
      // No operator input (for example under systemd, where stdin is empty): keep running until told to stop.
      await new Promise(() => undefined);
      return;
    }
    case 'base': {
      const b = await startBaseStation(dir, Number(opt('port', '2101')));
      console.log(`Relaying corrections on port ${b.port}`);
      process.on('SIGTERM', () => { b.stop(); process.exit(0); }); process.on('SIGINT', () => { b.stop(); process.exit(0); });
      await new Promise(() => undefined);
      return;
    }
    case 'fetch-rules': {
      const cfg = loadConfig(dir);
      const base = cfg.serverUrl.replace(/\/$/, '');
      if (flag('pin')) {
        const r = await fetch(`${base}/api/rulepack/public-key`);
        if (!r.ok) throw new Error(`could not fetch the key (${r.status})`);
        pinKey(dir, ((await r.json()) as { publicKey: string }).publicKey);
        console.log('Pinned the rule-pack key. From now on only packs signed by it are accepted.');
      }
      if (!cfg.deviceId) throw new Error('This kit is not registered yet');
      loadOrCreateIdentity(join(dir, cfg.keyFile));
      const up = new Uploader({ serverUrl: cfg.serverUrl, deviceId: cfg.deviceId, key: createPrivateKey(readFileSync(join(dir, cfg.keyFile))), outbox: new Outbox(join(dir, cfg.outboxDir)) });
      const sp = await up.fetchRulePack();
      if (!sp) throw new Error('could not download the rule pack');
      const a = acceptPack(dir, sp);
      if (!a.ok) throw new Error(a.reason);
      console.log(`Rule pack ${a.packVersion} installed. It applies the next time the kit starts.`);
      return;
    }
    default:
      console.log(usage);
      process.exitCode = cmd ? 2 : 0;
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
