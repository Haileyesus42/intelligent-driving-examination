import { createPublicKey, verify, generateKeyPairSync } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { kitConfigSchema, trackSchema, type KitConfig } from './config.js';
import { detectAll, detectBayCorrections, detectHarshBrake, detectKerb, detectRollback, detectSCurve, detectSpeed, detectStall, IMPLEMENTED_RULES } from './detectors.js';
import { fromYard, parsePath, toYard, distToPolyline } from './geo.js';
import { loadOrCreateIdentity, sha256, signRequest } from './identity.js';
import { encodeGga, encodeHdt, encodeRmc, parseNmea, sentence } from './nmea.js';
import { encodeObdRpm, encodeObdSpeed, parseObd } from './obd.js';
import { Outbox } from './outbox.js';
import { FrameBuilder, finalizeFrames, type RawFrame } from './pipeline.js';
import { medianOf, preflight, Recorder } from './recorder.js';
import { loadDrive, simulateDrive } from './sim.js';
import { Uploader } from './uploader.js';

const FIX = new URL('../fixtures/', import.meta.url);
const cfg: KitConfig = kitConfigSchema.parse({ kit: 'K-07', serverUrl: 'http://127.0.0.1:1', calibration: { origin: { lat: 9.0054, lon: 38.7636 }, xBearingDeg: 63 } });
const track = trackSchema.parse(JSON.parse(readFileSync(new URL('yard-1.json', FIX), 'utf8')));
const tmp = () => mkdtempSync(join(tmpdir(), 'edge-'));

/** Builds frames from a function of time. Positions are in yard metres. */
function frames(seconds: number, fn: (t: number) => Partial<RawFrame>, hz = 4): ReturnType<typeof finalizeFrames> {
  const raw: RawFrame[] = [];
  for (let i = 0; i <= seconds * hz; i++) {
    const t = i / hz;
    raw.push({ ts: 1e12 + t * 1000, t, x: 0, y: 0, h: 0, speedKmh: 0, rpm: 800, reverse: false, quality: 4, ...fn(t) });
  }
  return finalizeFrames(raw, hz);
}
/** Position for a car driving at constant signed speed (m/s) along +x from x0. */
const along = (x0: number, ms: number) => (t: number) => ({ x: x0 + ms * t, speedKmh: Math.abs(ms) * 3.6 });

describe('geo', () => {
  it('round-trips yard and GNSS coordinates to under a millimetre', () => {
    for (const p of [{ x: 0, y: 0 }, { x: 140, y: 88 }, { x: 12.3, y: 66.6 }]) {
      const g = fromYard(cfg.calibration, p);
      const b = toYard(cfg.calibration, g.lat, g.lon);
      expect(Math.hypot(b.x - p.x, b.y - p.y)).toBeLessThan(0.001);
    }
  });
  it('measures a known distance: 100 m along the yard x axis is 100 m on the ground', () => {
    const a = fromYard(cfg.calibration, { x: 0, y: 0 }), b = fromYard(cfg.calibration, { x: 100, y: 0 });
    const dN = (b.lat - a.lat) * 110574, dE = (b.lon - a.lon) * 111320 * Math.cos((9.0054 * Math.PI) / 180);
    expect(Math.hypot(dN, dE)).toBeGreaterThan(99.5);
    expect(Math.hypot(dN, dE)).toBeLessThan(100.5);
  });
  it('parses paths and measures distance to a polyline', () => {
    const [line] = parsePath('M0 0H10V10');
    expect(line).toHaveLength(3);
    expect(distToPolyline({ x: 5, y: 2 }, line!)).toBeCloseTo(2);
    expect(distToPolyline({ x: 12, y: 5 }, line!)).toBeCloseTo(2);
    expect(() => parsePath('M0 0C1 1 2 2 3 3')).toThrow(/unsupported/);
  });
});

describe('NMEA and OBD parsing', () => {
  it('round-trips a position to better than a millimetre', () => {
    const m = parseNmea(encodeGga(9.0054321, 38.7636789, 4));
    expect(m).toMatchObject({ type: 'GGA', quality: 4 });
    if (m?.type === 'GGA') { expect(Math.abs(m.lat - 9.0054321)).toBeLessThan(1e-9); expect(Math.abs(m.lon - 38.7636789)).toBeLessThan(1e-9); }
    const s = parseNmea(encodeGga(-1.5, -70.25, 5));
    if (s?.type === 'GGA') { expect(s.lat).toBeCloseTo(-1.5, 8); expect(s.lon).toBeCloseTo(-70.25, 8); }
  });
  it('reads speed, time and heading', () => {
    const r = parseNmea(encodeRmc(Date.UTC(2027, 2, 15, 6, 30, 15, 250), 36));
    expect(r).toMatchObject({ type: 'RMC', valid: true });
    if (r?.type === 'RMC') { expect(r.speedKmh).toBeCloseTo(36, 1); expect(r.timeMs).toBe(Date.UTC(2027, 2, 15, 6, 30, 15, 250)); }
    expect(parseNmea(encodeHdt(271.5))).toEqual({ type: 'HDT', headingDeg: 271.5 });
  });
  it('rejects bad checksums, truncation and garbage without throwing', () => {
    const good = encodeGga(9, 38, 4);
    expect(parseNmea(good.replace(/\*..$/, '*00'))).toBeNull();
    expect(parseNmea(good.slice(0, 30))).toBeNull();
    for (const junk of ['', '\u0000\u0001', '$GNGGA', 'hello', '$GNXXX,1*00', sentence('GNRMC,zz')]) expect(() => parseNmea(junk)).not.toThrow();
    expect(parseNmea(sentence('GNGGA,000000.00,,,,,0,00,,,M,,M,,'))).toMatchObject({ type: 'GGA', quality: 0 });
  });
  it('decodes OBD speed and rpm and ignores everything else', () => {
    expect(parseObd(encodeObdSpeed(87))).toEqual({ pid: 'speed', kmh: 87 });
    expect(parseObd(encodeObdRpm(2500))).toEqual({ pid: 'rpm', rpm: 2500 });
    expect(parseObd('410D3C')).toEqual({ pid: 'speed', kmh: 60 });
    for (const junk of ['NO DATA', '', '41', '7F 01 12', '41 99 00']) expect(parseObd(junk)).toBeNull();
  });
});

describe('device identity', () => {
  it('creates a private key readable only by its owner and refuses a leaky one', () => {
    const f = join(tmp(), 'device.key');
    expect(loadOrCreateIdentity(f).created).toBe(true);
    expect(loadOrCreateIdentity(f).created).toBe(false);
    chmodSync(f, 0o644);
    expect(() => loadOrCreateIdentity(f)).toThrow(/readable by other users/);
  });
  it('signs requests in the format the server verifies', () => {
    const { identity } = loadOrCreateIdentity(join(tmp(), 'k'));
    const body = Buffer.from('{"a":1}');
    const h = signRequest(identity.privateKey, 'dev-aaaaaaaa', 'POST', '/api/ingest/sessions', body, 1_700_000_000_000);
    const ok = verify(null, Buffer.from(`POST\n/api/ingest/sessions\n1700000000000\n${sha256(body)}`), createPublicKey(identity.publicKeyPem), Buffer.from(h['x-signature']!, 'base64'));
    expect(ok).toBe(true);
    expect(h['x-device-id']).toBe('dev-aaaaaaaa');
  });
});

describe('detectors', () => {
  const th = cfg.thresholds;
  it('speed: flags a sustained overspeed, ignores a brief spike and tolerance', () => {
    const fast = frames(20, (t) => ({ x: t * 7.2, speedKmh: t > 5 && t < 12 ? 26 : 15, h: 0 }));
    expect(detectSpeed(fast, th, 4)).toMatchObject({ ruleId: 'YARD_SPEED' });
    expect(detectSpeed(fast, th, 4)!.measurement).toMatch(/^26 km\/h for about [67] s/);
    const spike = frames(20, (t) => ({ x: t * 4, speedKmh: t > 5 && t < 5.75 ? 30 : 15 }));
    expect(detectSpeed(spike, th, 4)).toBeNull();
    const within = frames(20, (t) => ({ x: t * 6, speedKmh: 21.5 }));
    expect(detectSpeed(within, th, 4)).toBeNull();
  });
  it('harsh braking: flags 0.45 g, ignores gentle slowing', () => {
    // 50 km/h to 0 in 3.2 s is about 0.44 g
    const hard = frames(10, (t) => { const v = t < 3 ? 13.9 : Math.max(0, 13.9 - 4.3 * (t - 3)); return { x: t < 3 ? 13.9 * t : 41.7 + (13.9 * (t - 3) - 2.15 * (t - 3) ** 2), speedKmh: v * 3.6 }; });
    expect(detectHarshBrake(hard, th)).toMatchObject({ ruleId: 'HARSH_BRAKE' });
    const gentle = frames(10, (t) => { const v = Math.max(0, 8 - 0.8 * t); return { x: 8 * t - 0.4 * t * t, speedKmh: v * 3.6 }; });
    expect(detectHarshBrake(gentle, th)).toBeNull();
  });
  it('rollback: backward motion with reverse NOT selected counts; deliberate reversing does not', () => {
    const at = (reverse: boolean) => frames(12, (t) => ({ x: 52 - (t > 4 ? Math.min(t - 4, 1.5) * 0.3 : 0), y: 88, h: 0, speedKmh: t > 4 && t < 5.5 ? 1.1 : 0, reverse }));
    expect(detectRollback(at(false), track, th)).toMatchObject({ ruleId: 'SLOPE_ROLLBACK' });
    expect(detectRollback(at(true), track, th)).toBeNull();
    const small = frames(12, (t) => ({ x: 52 - (t > 4 ? Math.min(t - 4, 1.5) * 0.15 : 0), y: 88, h: 0, speedKmh: t > 4 && t < 5.5 ? 0.5 : 0 }));
    expect(detectRollback(small, track, th)).toBeNull();
    const outside = frames(12, (t) => ({ x: 100 - (t > 4 ? Math.min(t - 4, 1.5) * 0.3 : 0), y: 50, h: 0, speedKmh: t > 4 && t < 5.5 ? 1.1 : 0 }));
    expect(detectRollback(outside, track, th)).toBeNull();
  });
  it('stall: needs the engine to stop and then restart', () => {
    const f = (restart: boolean) => frames(20, (t) => ({ x: t, rpm: t >= 5 && t < 7 ? 0 : t >= 7 && !restart ? 0 : 900, speedKmh: 8 }));
    expect(detectStall(f(true), 4)).toMatchObject({ ruleId: 'STALL', timeSec: 5 });
    expect(detectStall(f(false), 4)).toBeNull();
    expect(detectStall(frames(20, () => ({ rpm: 900 })), 4)).toBeNull();
  });
  it('bay corrections: counts direction changes and respects the limit', () => {
    const zigzag = (changes: number) => frames(60, (t) => {
      const seg = Math.floor(t / 4), within = t % 4;
      if (seg > changes) return { x: 88, y: 18, h: 0, speedKmh: 0 };
      const dir = seg % 2 === 0 ? 1 : -1;
      return { x: 88 + (seg % 2 === 0 ? within : 4 - within) * 0.5, y: 18, h: 0, speedKmh: 1.8, reverse: dir < 0 };
    });
    expect(detectBayCorrections(zigzag(3), track, th, 4)).toBeNull();
    expect(detectBayCorrections(zigzag(5), track, th, 4)).toMatchObject({ ruleId: 'BAY_CORRECTIONS' });
  });
  it('S-curve: wheels beyond the edge are flagged; the noise margin is respected', () => {
    // A straight 4.4 m wide corridor so the arithmetic is exact. Wheels sit 0.775 m either side of the antenna.
    const straight = { ...track, sCurve: { path: 'M50 20V64', halfWidthM: 2.2, zone: 'S-curve' } };
    const run = (offset: number) => frames(10, (t) => ({ x: 50 + offset, y: 22 + t * 3, h: 90, speedKmh: 10.8 }));
    expect(detectSCurve(run(0), straight, cfg)).toBeNull();
    expect(detectSCurve(run(1.0), straight, cfg)).toBeNull();
    expect(detectSCurve(run(1.43), straight, cfg)).toBeNull(); // 0.5 cm over: inside the 3 cm noise margin
    const over = detectSCurve(run(1.5), straight, cfg)!; // 7.5 cm over
    expect(over.ruleId).toBe('SCURVE_BOUNDARY');
    expect(over.measurements[0]!.valueCm).toBeGreaterThanOrEqual(7);
    expect(over.measurements[0]!.valueCm).toBeLessThanOrEqual(8);
    expect(detectSCurve(run(-1.5), straight, cfg)!.measurement).toMatch(/left wheel|right wheel/);
    // on the real curving corridor, driving dead straight (ignoring the bends) leaves it
    expect(detectSCurve(run(0), track, cfg)).not.toBeNull();
  });
  it('kerb: reports the nearest wheel distance and stays quiet when close enough', () => {
    const park = (y: number) => frames(10, (t) => ({ x: t < 2 ? 22 + t * 2.5 : 27, y, h: 0, speedKmh: t < 2 ? 9 : 0 }));
    const far = detectKerb(park(69.5), track, cfg, 4)!;
    expect(far.ruleId).toBe('KERB_DISTANCE');
    expect(far.measurements[0]!.valueCm).toBeGreaterThan(40);
    expect(detectKerb(park(70.7), track, cfg, 4)).toBeNull(); // wheel at 71.475, 12 cm from kerb line at 71.6
  });
  it('implements the rules it claims and nothing else', () => {
    expect([...IMPLEMENTED_RULES].sort()).toEqual(['BAY_CORRECTIONS', 'HARSH_BRAKE', 'KERB_DISTANCE', 'SCURVE_BOUNDARY', 'SLOPE_ROLLBACK', 'STALL', 'YARD_SPEED']);
    expect(detectAll(frames(5, () => ({})), track, cfg)).toEqual([]);
  });
});

describe('sensor pipeline on the scripted drive', () => {
  const drive = loadDrive(new URL('drive.json', FIX));
  const sim = simulateDrive(drive, cfg.calibration, cfg.hz);
  it('recovers the path from raw NMEA/OBD text to within 10 cm, with no rejected lines', () => {
    expect(sim.rejectedLines).toBe(0);
    expect(sim.frames).toHaveLength(drive.samples.length);
    const err = Math.max(...sim.frames.map((f, i) => Math.hypot(f.x - drive.samples[i]![1]!, f.y - drive.samples[i]![2]!)));
    expect(err).toBeLessThan(0.1);
  });
  it('is repeatable for the same seed', () => {
    const again = simulateDrive(drive, cfg.calibration, cfg.hz);
    expect(again.frames[500]).toEqual(sim.frames[500]);
    expect(again.segments[3]!.equals(sim.segments[3]!)).toBe(true);
  });
  it('finds the faults the drive contains, at the right moments', () => {
    const rec = new Recorder(cfg, track);
    sim.frames.forEach((f) => rec.addFrame(f));
    sim.segments.forEach((x) => rec.addSegment(x));
    const out = rec.finish({ name: 'n', ref: 'r', category: 'Private car', centre: 'c' }, { clockOffsetMs: 4 });
    const by = Object.fromEntries(out.detections.map((d) => [d.ruleId, d]));
    expect(by['SLOPE_ROLLBACK']!.timeSec).toBeGreaterThan(38);
    expect(by['SLOPE_ROLLBACK']!.timeSec).toBeLessThan(42);
    expect(by['SLOPE_ROLLBACK']!.measurements[0]!.valueCm).toBeGreaterThan(38);
    expect(by['SLOPE_ROLLBACK']!.measurements[0]!.valueCm).toBeLessThan(50);
    expect(by['YARD_SPEED']!.measurement).toMatch(/^2[5-7] km\/h/);
    expect(Math.abs(by['SCURVE_BOUNDARY']!.timeSec - 251)).toBeLessThan(10);
    expect(by['KERB_DISTANCE']).toBeDefined();
    const body = JSON.parse(out.payloadJson);
    expect(body.telemetry.samples).toHaveLength(1381);
    expect(body.integrity.segments).toHaveLength(out.segments.length);
    expect(body.integrity.segments[0]).toBe(sha256(out.segments[0]!));
  });
  it('turns stale position into "no fix", never into a confident old position', () => {
    const hub = new FrameBuilder(cfg.calibration);
    const g = fromYard(cfg.calibration, { x: 10, y: 10 });
    hub.onNmea(encodeGga(g.lat, g.lon, 4), 1000); hub.onNmea(encodeHdt(63), 1000);
    expect(hub.tick(1100)!.quality).toBe(4);
    expect(hub.tick(2500)!.quality).toBe(0);
    expect(new FrameBuilder(cfg.calibration).tick(1000)).toBeNull();
  });
  it('counts garbage lines instead of crashing on them', () => {
    const hub = new FrameBuilder(cfg.calibration);
    hub.onNmea('$GNGGA,garbage*00', 1); hub.onObd('SEARCHING...', 1); hub.onObd('41 0D 00 00', 1);
    expect(hub.rejected).toBeGreaterThanOrEqual(2);
  });
  it('pre-test check demands a steady RTK fix', () => {
    expect(preflight(sim.frames.slice(0, 12), 4, true).ok).toBe(true);
    expect(preflight([], 4, true).ok).toBe(false);
    const floaty = sim.frames.slice(0, 12).map((f, i) => (i === 11 ? { ...f, quality: 5 } : f));
    expect(preflight(floaty, 4, true).reasons.join()).toMatch(/RTK/);
    expect(preflight(sim.frames.slice(0, 12), 4, false).ok).toBe(false);
    expect(medianOf([5, 1, 3])).toBe(3);
  });
  it('detects a stall injected into the stream', () => {
    const s = simulateDrive(drive, cfg.calibration, cfg.hz, { stallAt: 100 });
    const out = detectAll(finalizeFrames(s.frames, cfg.hz), track, cfg);
    expect(out.find((d) => d.ruleId === 'STALL')?.timeSec).toBeCloseTo(100, 0);
  });
});

describe('outbox and uploader', () => {
  let srv: Server | null = null;
  afterEach(() => new Promise<void>((r) => (srv ? srv.close(() => r()) : r())));

  const id = generateKeyPairSync('ed25519');
  interface Stub { url: string; calls: string[]; mode: { session: number[]; segment: Record<number, number[]> }; sessions: Set<string> }
  async function stub(): Promise<Stub> {
    const s: Stub = { url: '', calls: [], mode: { session: [], segment: {} }, sessions: new Set() };
    srv = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks);
        const sig = verify(null, Buffer.from(`${req.method}\n${req.url}\n${req.headers['x-timestamp']}\n${sha256(body)}`), id.publicKey, Buffer.from(String(req.headers['x-signature']), 'base64'));
        const reply = (code: number, j: object) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
        if (!sig) return reply(401, { error: { code: 'device_auth_failed', message: 'x' } });
        s.calls.push(`${req.method} ${req.url}`);
        if (req.method === 'POST') {
          const forced = s.mode.session.shift();
          if (forced) return reply(forced, { error: { code: 'forced', message: 'forced' } });
          const ref = JSON.parse(body.toString()).clientRef as string;
          const dup = s.sessions.has(ref); s.sessions.add(ref);
          return reply(dup ? 200 : 201, { sessionId: 'S-9001', duplicate: dup });
        }
        const idx = Number(req.url!.split('/').pop());
        const forced = s.mode.segment[idx]?.shift();
        if (forced) return reply(forced, { error: { code: 'forced', message: 'forced' } });
        reply(200, { received: 1, expected: 1 });
      });
    }).listen(0, '127.0.0.1');
    await new Promise((r) => srv!.once('listening', r));
    s.url = `http://127.0.0.1:${(srv!.address() as AddressInfo).port}`;
    return s;
  }
  const setup = (url: string) => {
    const dir = tmp();
    const outbox = new Outbox(join(dir, 'outbox'));
    let now = 1_000_000;
    const clock = { now: () => now, advance: (ms: number) => { now += ms; } };
    const up = new Uploader({ serverUrl: url, deviceId: 'dev-aaaaaaaa', key: id.privateKey, outbox, now: clock.now, rng: () => 0.5 });
    outbox.enqueue('11111111-1111-4111-8111-111111111111', JSON.stringify({ clientRef: '11111111-1111-4111-8111-111111111111' }), [Buffer.from('a'), Buffer.from('b'), Buffer.from('c')]);
    return { dir, outbox, clock, up, ref: '11111111-1111-4111-8111-111111111111' };
  };

  it('uploads a session and its segments, then frees the disk', async () => {
    const s = await stub(); const { up, outbox, dir, ref } = setup(s.url);
    const r = await up.flush();
    expect(r.uploaded).toEqual(['S-9001']);
    expect(s.calls).toEqual(['POST /api/ingest/sessions', `PUT /api/ingest/sessions/${ref}/segments/0`, `PUT /api/ingest/sessions/${ref}/segments/1`, `PUT /api/ingest/sessions/${ref}/segments/2`]);
    expect(outbox.list()[0]!.status).toBe('done');
    expect(existsSync(join(dir, 'outbox', ref, 'segments'))).toBe(false);
  });
  it('keeps the test when the network is down and succeeds later, with backoff', async () => {
    const down = setup('http://127.0.0.1:1');
    const r1 = await down.up.flush();
    expect(r1).toMatchObject({ networkDown: true, pending: 1 });
    expect(down.outbox.list()[0]).toMatchObject({ status: 'pending', attempts: 1 });
    expect((await down.up.flush()).pending).toBe(1); // too soon: not retried
    expect(down.outbox.list()[0]!.attempts).toBe(1);
    const s = await stub();
    const up2 = new Uploader({ serverUrl: s.url, deviceId: 'dev-aaaaaaaa', key: id.privateKey, outbox: down.outbox, now: () => down.clock.now() + 60_000, rng: () => 0.5 });
    expect((await up2.flush()).uploaded).toEqual(['S-9001']);
  });
  it('resumes mid-upload without re-sending the session or finished segments', async () => {
    const s = await stub(); s.mode.segment[1] = [503];
    const { up, outbox, clock, ref } = setup(s.url);
    expect((await up.flush()).pending).toBe(1);
    expect(outbox.list()[0]).toMatchObject({ sessionSent: true, segmentsSent: [0] });
    clock.advance(10 * 60_000);
    expect((await up.flush()).uploaded).toEqual(['S-9001']);
    expect(s.calls.filter((c) => c.startsWith('POST'))).toHaveLength(1);
    expect(s.calls.filter((c) => c.endsWith('/segments/0'))).toHaveLength(1);
    expect(s.calls.filter((c) => c.endsWith('/segments/1'))).toHaveLength(2);
    void ref;
  });
  it('gives up permanently on a content rejection, but not on a server error', async () => {
    const s = await stub(); s.mode.session = [422];
    const { up, outbox } = setup(s.url);
    expect((await up.flush()).rejected).toBe(1);
    expect(outbox.list()[0]).toMatchObject({ status: 'rejected' });
    expect(outbox.list()[0]!.lastError).toMatch(/422/);
    const s2 = await stub(); s2.mode.session = [500];
    const b = setup(s2.url);
    expect((await b.up.flush()).pending).toBe(1);
    expect(b.outbox.list()[0]!.status).toBe('pending');
  });
  it('waits a long time after an authentication failure instead of hammering', async () => {
    const s = await stub();
    const wrong = generateKeyPairSync('ed25519').privateKey;
    const dir = tmp(); const outbox = new Outbox(join(dir, 'o'));
    outbox.enqueue('22222222-2222-4222-8222-222222222222', '{}', []);
    let now = 5_000_000;
    const up = new Uploader({ serverUrl: s.url, deviceId: 'dev-aaaaaaaa', key: wrong, outbox, now: () => now, rng: () => 1 });
    await up.flush();
    const e = outbox.list()[0]!;
    expect(e.lastError).toMatch(/401/);
    expect(e.nextAttemptAt - now).toBeGreaterThanOrEqual(5 * 60_000);
  });
  it('never exposes a half-written test and cleans up crash leftovers', () => {
    const dir = tmp(); const ob = new Outbox(dir);
    mkdirSync(join(dir, '.staging-x', 'segments'), { recursive: true });
    writeFileSync(join(dir, '.staging-x', 'session.json'), '{}');
    expect(ob.list()).toEqual([]);
    ob.cleanStaging();
    expect(existsSync(join(dir, '.staging-x'))).toBe(false);
    ob.enqueue('r1', '{"a":1}', [Buffer.from('x')]);
    expect(ob.list()).toHaveLength(1);
    expect(ob.readSession('r1').toString()).toBe('{"a":1}');
  });
  it('re-sends byte-identical session bodies on retry', async () => {
    const s = await stub(); s.mode.session = [503];
    const { up, outbox, clock, ref } = setup(s.url);
    const before = outbox.readSession(ref);
    await up.flush(); clock.advance(10 * 60_000); await up.flush();
    expect(outbox.list()[0]!.status).toBe('done');
    expect(before.toString()).toBe('{"clientRef":"11111111-1111-4111-8111-111111111111"}');
  });
});
