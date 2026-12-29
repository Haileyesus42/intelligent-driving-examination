import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CorrectionRelay } from './base.js';
import { CameraRecorder } from './camera.js';
import { Elm327 } from './elm327.js';
import { DigitalInput } from './inputs.js';
import { acceptPack, effectiveConfig, pinKey } from './rules.js';
import { encodeGga } from './nmea.js';
import { GnssSplitter, type ByteSource } from './stream.js';
import { encodeRelPosNed, parseRelPosNed, relPosToHeading, encodeUbx, type HeadingPolicy } from './ubx.js';
import { kitConfigSchema } from './config.js';
import { Uploader } from './uploader.js';
import { Outbox } from './outbox.js';
import { generateKeyPairSync as gk } from 'node:crypto';
import { Recorder } from './recorder.js';
import trackJson from '../fixtures/yard-1.json' with { type: 'json' };

let tmp: string;
beforeEach(() => { tmp = mkdtempSync(join(tmpdir(), 'hw-')); });
afterEach(() => rmSync(tmp, { recursive: true, force: true }));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => boolean, ms = 8000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await wait(25); return f(); };

describe('UBX heading', () => {
  const pol: HeadingPolicy = { offsetDeg: 0, maxAccDeg: 1, baselineM: 1, baselineToleranceM: 0.05 };
  it('round-trips a relative-position message', () => {
    const frame = encodeRelPosNed({ headingDeg: 123.45678, headingAccDeg: 0.4, lengthM: 1.02 });
    const rp = parseRelPosNed(frame.subarray(6, 6 + 64))!;
    expect(rp.headingDeg).toBeCloseTo(123.45678, 4);
    expect(rp.headingAccDeg).toBeCloseTo(0.4, 4);
    expect(rp.lengthM).toBeCloseTo(1.02, 2);
    expect(rp.carrier).toBe('fixed');
  });
  it('accepts a good heading, applies the mounting offset and wraps it', () => {
    const rp = parseRelPosNed(encodeRelPosNed({ headingDeg: 350 }).subarray(6, 70))!;
    expect(relPosToHeading(rp, { ...pol, offsetDeg: 20 })).toEqual({ headingDeg: expect.closeTo(10, 3) });
  });
  it.each([
    ['float solution', { carrier: 'float' as const }, /float/],
    ['poor accuracy', { headingAccDeg: 2.5 }, /accuracy/],
    ['wrong baseline length', { lengthM: 1.4 }, /baseline/],
    ['invalid flag', { headingValid: false }, /not valid/],
  ])('refuses a heading with %s', (_n, over, msg) => {
    const rp = parseRelPosNed(encodeRelPosNed({ headingDeg: 90, ...over }).subarray(6, 70))!;
    const r = relPosToHeading(rp, pol);
    expect('reject' in r && r.reject).toMatch(msg);
  });
  it('rejects a payload of the wrong size', () => { expect(parseRelPosNed(Buffer.alloc(60))).toBeNull(); });
});

describe('GnssSplitter', () => {
  const collect = (s: GnssSplitter) => { const out: string[] = []; s.on('nmea', (l: string) => out.push(`N:${l}`)); s.on('ubx', (c: number, i: number) => out.push(`U:${c}.${i}`)); return out; };
  it('splits NMEA and UBX from one stream, even one byte at a time', () => {
    const s = new GnssSplitter(); const out = collect(s);
    const bytes = Buffer.concat([Buffer.from(encodeGga(9, 38, 4) + '\r\n'), encodeRelPosNed({ headingDeg: 10 }), Buffer.from(encodeGga(9, 38, 4) + '\r\n')]);
    for (const b of bytes) s.push(Buffer.from([b]));
    expect(out.map((x) => x.split(':')[0]!)).toEqual(['N', 'U', 'N']);
    expect(out[1]).toBe('U:1.60');
    expect(s.bad).toBe(0);
  });
  it('skips a corrupted binary frame, counts it, and recovers', () => {
    const s = new GnssSplitter(); const out = collect(s);
    const good = encodeRelPosNed({ headingDeg: 10 });
    const bad = Buffer.from(good); bad[20] ^= 0xff;
    s.push(Buffer.concat([Buffer.from('garbage\xb5\x00'), bad, Buffer.from(encodeGga(9, 38, 4) + '\r\n'), good]));
    expect(out.filter((x) => x.startsWith('U:')).length).toBe(1);
    expect(out.some((x) => x.startsWith('N:$GNGGA'))).toBe(true);
    expect(s.bad).toBeGreaterThan(0);
  });
  it('never throws or grows without bound on junk', () => {
    const s = new GnssSplitter();
    expect(() => { for (let i = 0; i < 200; i++) s.push(Buffer.alloc(500, i % 256)); }).not.toThrow();
    s.push(encodeUbx(1, 0x3c, Buffer.alloc(64)));
  });
});

class FakeElm extends EventEmitter implements ByteSource {
  connected = true; seen: string[] = []; mode: 'ok' | 'silent' | 'nodata' = 'ok';
  start(): void { /* */ } stop(): void { /* */ }
  write(d: Buffer | string): boolean {
    const cmd = d.toString().trim(); this.seen.push(cmd);
    if (this.mode === 'silent') return true;
    const reply = cmd === '010D' ? (this.mode === 'nodata' ? 'NO DATA' : 'SEARCHING...\r41 0D 2D') : cmd === '010C' ? '41 0C 0F A0' : 'OK';
    setImmediate(() => this.emit('data', Buffer.from(`${reply}\r\r>`)));
    return true;
  }
}
describe('Elm327', () => {
  it('initialises, polls and passes only valid readings on', async () => {
    const f = new FakeElm(); const got: string[] = [];
    const e = new Elm327(f, (l) => got.push(l), { pollMs: 1, timeoutMs: 200 }); e.start();
    await until(() => got.length >= 4);
    e.stop();
    expect(f.seen.slice(0, 6)).toEqual(['ATZ', 'ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATSP0']);
    expect(got.slice(0, 2)).toEqual(['41 0D 2D', '41 0C 0F A0']);
  });
  it('drops "NO DATA" and does not wedge', async () => {
    const f = new FakeElm(); f.mode = 'nodata'; const got: string[] = [];
    const e = new Elm327(f, (l) => got.push(l), { pollMs: 1, timeoutMs: 200 }); e.start();
    await until(() => got.some((l) => l.startsWith('41 0C')));
    e.stop();
    expect(got.every((l) => l.startsWith('41 0C'))).toBe(true);
  });
  it('re-initialises after the adapter goes silent', async () => {
    const f = new FakeElm(); const got: string[] = [];
    const e = new Elm327(f, (l) => got.push(l), { pollMs: 1, timeoutMs: 60 }); e.start();
    await until(() => got.length >= 2);
    f.mode = 'silent'; await wait(200); f.mode = 'ok'; const before = got.length;
    await until(() => got.length > before + 1);
    e.stop();
    expect(f.seen.filter((c) => c === 'ATZ').length).toBeGreaterThanOrEqual(2);
    expect(e.timeouts).toBeGreaterThan(0);
  }, 15000);
});

describe('DigitalInput', () => {
  it('ignores a one-poll glitch but reports a stable change; unknown is not "off"', () => {
    const f = join(tmp, 'gpio'); writeFileSync(f, '0');
    const i = new DigitalInput(f, { stablePolls: 3 }); const changes: boolean[] = []; let unknown = 0;
    i.on('change', (v: boolean) => changes.push(v)); i.on('unknown', () => unknown++);
    i.poll(); expect(i.known).toBe(true); expect(i.active).toBe(false);
    writeFileSync(f, '1'); i.poll(); writeFileSync(f, '0'); i.poll(); i.poll();
    expect(i.active).toBe(false);
    writeFileSync(f, '1'); i.poll(); i.poll(); expect(i.active).toBe(false); i.poll(); expect(i.active).toBe(true);
    rmSync(f); i.poll();
    expect(i.known).toBe(false); expect(unknown).toBe(1); expect(i.active).toBe(true);
    expect(changes).toEqual([false, true]);
  });
  it('can invert (normally-closed switch)', () => {
    const f = join(tmp, 'g'); writeFileSync(f, '0');
    const i = new DigitalInput(f, { invert: true }); i.poll(); expect(i.active).toBe(true);
  });
});

const ffmpegOk = spawnSync('ffmpeg', ['-version']).status === 0;
describe.skipIf(!ffmpegOk)('CameraRecorder (real ffmpeg, synthetic source)', () => {
  const opts = (dir: string) => ({ name: 'front', url: 'testsrc=size=160x120:rate=10', dir, segmentSec: 2, stallSec: 3, inputArgs: ['-re', '-f', 'lavfi'], codecArgs: ['-c:v', 'libx264', '-preset', 'ultrafast', '-g', '10'] });
  it('produces playable, ordered segments and returns the last partial one on stop', async () => {
    const cam = new CameraRecorder(opts(join(tmp, 'v')));
    const segs: { i: number; b: Buffer }[] = [];
    cam.on('segment', (i: number, b: Buffer) => segs.push({ i, b }));
    cam.beginRecording();
    cam.start();
    await until(() => cam.receiving, 8000);
    await wait(5200);
    await cam.stop();
    expect(segs.map((s) => s.i)).toEqual(segs.map((_, k) => k));
    expect(segs.length).toBeGreaterThanOrEqual(3);
    for (const s of segs) {
      const f = join(tmp, `s${s.i}.ts`); writeFileSync(f, s.b);
      const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', f], { encoding: 'utf8' });
      const codecs = r.stdout.split('\n').map((x) => x.trim()).filter(Boolean);
      expect(codecs.length).toBeGreaterThan(0);
      expect(codecs.every((c) => c === 'h264')).toBe(true);
    }
    expect(cam.lost).toBe(false);
  }, 30000);
  it('keeps nothing while in standby', async () => {
    const cam = new CameraRecorder(opts(join(tmp, 'v0')));
    let n = 0; cam.on('segment', () => n++);
    cam.start(); await until(() => cam.receiving, 8000); await wait(4500); await cam.stop();
    expect(n).toBe(0); expect(cam.receiving).toBe(true);
  }, 30000);
  it('reports a lost camera when the stream dies', async () => {
    const cam = new CameraRecorder({ ...opts(join(tmp, 'v2')), url: join(tmp, 'does-not-exist.mp4'), inputArgs: [], codecArgs: ['-c', 'copy'] });
    let why = ''; cam.on('lost', (w: string) => { why = w; });
    cam.start();
    await until(() => cam.lost, 6000);
    await cam.stop();
    expect(cam.lost).toBe(true); expect(why).toMatch(/ffmpeg exited/);
  }, 15000);
  it('reports a stalled camera (process alive, no data)', async () => {
    const cam = new CameraRecorder({ ...opts(join(tmp, 'v3')), stallSec: 1.2 });
    let lost = false; cam.on('lost', () => { lost = true; });
    cam.start();
    await until(() => cam.receiving, 8000);
    process.kill((cam as unknown as { proc: { pid: number } }).proc.pid, 'SIGSTOP');
    await until(() => lost, 6000);
    process.kill((cam as unknown as { proc: { pid: number } }).proc.pid, 'SIGCONT');
    await cam.stop();
    expect(lost).toBe(true);
  }, 30000);
});

describe('rule pack client', () => {
  const sk = gk('ed25519');
  const mk = (key: KeyObject, packVersion: number, over: Record<string, unknown> = {}) => {
    const payload = JSON.stringify({ packVersion, ruleSet: { id: 'ET-PRACTICAL-B', version: '2027.1' }, issuedAt: 'x', thresholds: { speedLimitKmh: 25, rollbackCm: 35, ...over } });
    return { payload, signature: sign(null, Buffer.from(payload), key).toString('base64') };
  };
  const pem = sk.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const cfg = () => kitConfigSchema.parse({ kit: 'K-01', serverUrl: 'http://x', calibration: { origin: { lat: 9, lon: 38 }, xBearingDeg: 0 } });
  it('refuses packs until a key is pinned', () => { expect(acceptPack(tmp, mk(sk.privateKey, 1))).toMatchObject({ ok: false, reason: expect.stringMatching(/pinned/) }); });
  it('applies a signed pack over local thresholds', () => {
    pinKey(tmp, pem);
    expect(acceptPack(tmp, mk(sk.privateKey, 2))).toEqual({ ok: true, packVersion: 2 });
    const e = effectiveConfig(tmp, cfg());
    expect(e.packVersion).toBe(2); expect(e.cfg.thresholds.speedLimitKmh).toBe(25); expect(e.cfg.thresholds.rollbackCm).toBe(35);
  });
  it('rejects a pack signed by another key, an older version and invalid thresholds', () => {
    pinKey(tmp, pem);
    expect(acceptPack(tmp, mk(gk('ed25519').privateKey, 3))).toMatchObject({ ok: false, reason: expect.stringMatching(/Signature/) });
    acceptPack(tmp, mk(sk.privateKey, 5));
    expect(acceptPack(tmp, mk(sk.privateKey, 4))).toMatchObject({ ok: false, reason: expect.stringMatching(/older/) });
    expect(acceptPack(tmp, mk(sk.privateKey, 6, { rollbackCm: -1 }))).toMatchObject({ ok: false });
    expect(effectiveConfig(tmp, cfg()).packVersion).toBe(5);
  });
  it('ignores a pack file edited by hand', () => {
    pinKey(tmp, pem); acceptPack(tmp, mk(sk.privateKey, 2));
    const f = join(tmp, 'rulepack.json'); const sp = JSON.parse(readFileSync(f, 'utf8'));
    writeFileSync(f, JSON.stringify({ ...sp, payload: sp.payload.replace('"speedLimitKmh":25', '"speedLimitKmh":99') }));
    const e = effectiveConfig(tmp, cfg());
    expect(e.packVersion).toBe(0); expect(e.cfg.thresholds.speedLimitKmh).toBe(20);
  });
});

describe('CorrectionRelay', () => {
  it('sends the same bytes to every connected car and reports clients and rate', async () => {
    const src = new EventEmitter() as EventEmitter & ByteSource; (src as unknown as { connected: boolean }).connected = true; src.start = () => undefined; src.stop = () => undefined; src.write = () => true;
    let t = 1_000_000;
    const relay = new CorrectionRelay(src, () => t);
    const port = await relay.listen(0, '127.0.0.1');
    const got = [Buffer.alloc(0), Buffer.alloc(0)];
    const socks = [0, 1].map((k) => { const s = connect(port, '127.0.0.1'); s.on('data', (d) => { got[k] = Buffer.concat([got[k]!, d]); }); return s; });
    await until(() => relay.clientCount === 2);
    const rtcm = Buffer.from([0xd3, 0x00, 0x13, ...Array(25).fill(7)]);
    src.emit('data', rtcm); src.emit('data', rtcm);
    await until(() => got.every((g) => g.length === rtcm.length * 2));
    expect(got[0]!.equals(Buffer.concat([rtcm, rtcm]))).toBe(true);
    expect(relay.bytesPerSec).toBe(Math.round((rtcm.length * 2) / 10));
    t += 20_000; expect(relay.bytesPerSec).toBe(0);
    socks.forEach((s) => s.destroy()); await until(() => relay.clientCount === 0);
    relay.close();
  });
});

describe('uploader video policy', () => {
  it('sends the session record on a metered link but holds the video until the network is unmetered', async () => {
    const calls: string[] = []; let allowed = false;
    const fetchFn = (async (url: string, init: RequestInit) => { calls.push(`${init.method} ${new URL(url).pathname}`); return new Response(JSON.stringify({ sessionId: 's1' }), { status: 200 }); }) as unknown as typeof fetch;
    const outbox = new Outbox(join(tmp, 'ob')); outbox.enqueue('r1', '{"a":1}', [Buffer.from('x'), Buffer.from('y')]);
    const up = new Uploader({ serverUrl: 'http://h', deviceId: 'dev-00000001', key: gk('ed25519').privateKey, outbox, fetchFn, videoAllowed: () => allowed });
    let r = await up.flush();
    expect(calls).toEqual(['POST /api/ingest/sessions']);
    expect(r).toMatchObject({ uploaded: [], pending: 1, videoDeferred: 1 });
    expect(outbox.list()[0]).toMatchObject({ sessionSent: true, status: 'pending', attempts: 0 });
    allowed = true;
    r = await up.flush();
    expect(calls.slice(1)).toEqual(['PUT /api/ingest/sessions/r1/segments/0', 'PUT /api/ingest/sessions/r1/segments/1']);
    expect(r.uploaded).toEqual(['s1']);
  });
});

describe('consent in the recording', () => {
  const cfg = kitConfigSchema.parse({ kit: 'K-01', serverUrl: 'http://x', calibration: { origin: { lat: 9, lon: 38 }, xBearingDeg: 0 } });
  it('is carried into the signed session body', () => {
    const rec = new Recorder(cfg, trackJson as never);
    for (let i = 0; i < 8; i++) rec.addFrame({ ts: 1000 + i * 250, t: i * 0.25, x: 10, y: 10, h: 0, speedKmh: 0, rpm: 800, reverse: false, quality: 4 });
    const consent = { confirmedAt: '2027-02-01T10:00:00.000Z', wordingVersion: 'v1', wordingSha256: 'b'.repeat(64), method: 'operator_attested' as const };
    expect(JSON.parse(rec.finish({ name: 'n', ref: 'r', category: 'c', centre: 'x', consent }).payloadJson).consent).toEqual(consent);
  });
  it('the live kit will not start a test without it, whatever the interface', async () => {
    const { LiveKit } = await import('./runtime.js');
    const kit = new LiveKit(cfg, trackJson as never, { gnss: { kind: 'tcp', host: '127.0.0.1', port: 9 }, heading: 'nmea', ubx: { offsetDeg: 0, maxAccDeg: 1, baselineM: 1, baselineToleranceM: 0.05 }, cameras: [], video: { segmentSec: 10, stallSec: 8 }, health: { intervalSec: 60, batteryScale: 0.001 } }, tmp);
    expect(() => kit.beginTest({ name: 'n', ref: 'r', category: 'c', centre: 'x' })).toThrow(/consent is required/);
  });
});

describe('Recorder manifest', () => {
  const cfg = kitConfigSchema.parse({ kit: 'K-01', serverUrl: 'http://x', calibration: { origin: { lat: 9, lon: 38 }, xBearingDeg: 0 } });
  const frames = (rec: Recorder) => { for (let i = 0; i < 8; i++) rec.addFrame({ ts: 1000 + i * 250, t: i * 0.25, x: 10, y: 10, h: 0, speedKmh: 0, rpm: 800, reverse: false, quality: 4 }); };
  it('keeps bare hashes for one camera and names cameras otherwise; records tamper detail and interruption', () => {
    const one = new Recorder(cfg, trackJson as never); frames(one); one.addSegment(Buffer.from('a'));
    expect(JSON.parse(one.finish({ name: 'n', ref: 'r', category: 'c', centre: 'x' }).payloadJson).integrity.segments).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/)]);
    const two = new Recorder(cfg, trackJson as never); frames(two);
    two.addSegment(Buffer.from('a'), 'front'); two.addSegment(Buffer.from('b'), 'cabin'); two.reportTamper('camera_lost', 12.5);
    const i = JSON.parse(two.finish({ name: 'n', ref: 'r', category: 'c', centre: 'x' }, { clockOffsetMs: 0, interrupted: true }).payloadJson).integrity;
    expect(i.segments.map((s: { camera: string }) => s.camera)).toEqual(['front', 'cabin']);
    expect(i).toMatchObject({ tamperEvents: 1, tamperDetail: [{ kind: 'camera_lost', tSec: 12.5 }], interrupted: true });
  });
});
