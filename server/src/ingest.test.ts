import { createHash, generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { verifyAudit } from './audit.js';
import { loadConfig } from './config.js';
import { openDb, type DB } from './db.js';
import { DEMO_PASSWORD } from './seed/data.js';
import { seedDatabase } from './seed/run.js';
import { buildTelemetry } from './seed/track.js';
import { checkConsent } from './ingest.js';
import { THRESHOLDS, verifyPack, currentPack } from './rulepack.js';
import { CATALOGUE } from './seed/data.js';

let app: FastifyInstance;
let db: DB;
const H = { 'x-requested-with': 'fetena' };
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

beforeEach(async () => {
  const cfg = loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:', SEGMENT_DIR: mkdtempSync(join(tmpdir(), 'seg-')), LOGIN_RATE_MAX: '1000' } as NodeJS.ProcessEnv);
  db = openDb(':memory:');
  seedDatabase(db);
  app = await buildApp(cfg, db);
});
afterEach(async () => { await app.close(); db.close(); });

async function login(username: string) {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { username, password: DEMO_PASSWORD } });
  return { ...H, cookie: `fetena_token=${res.cookies.find((c) => c.name === 'fetena_token')!.value}` };
}

interface Dev { id: string; key: KeyObject }
async function registerDevice(kit = 'K-21'): Promise<Dev> {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const mgr = await login('manager');
  const res = await app.inject({ method: 'POST', url: '/api/devices', headers: mgr, payload: { kit, publicKey: publicKey.export({ type: 'spki', format: 'pem' }) } });
  expect(res.statusCode).toBe(201);
  return { id: res.json().id, key: privateKey };
}

function signed(dev: Dev, method: string, path: string, body: Buffer, opts: { ts?: number; id?: string } = {}) {
  const ts = String(opts.ts ?? Date.now());
  const sig = sign(null, Buffer.from(`${method}\n${path}\n${ts}\n${sha(body)}`), dev.key).toString('base64');
  return { 'x-device-id': opts.id ?? dev.id, 'x-timestamp': ts, 'x-signature': sig };
}

const segs = [Buffer.from('segment-zero'), Buffer.from('segment-one')];
function payload(over: Record<string, unknown> = {}) {
  return {
    clientRef: randomUUID(),
    startedAt: new Date().toISOString(),
    candidateName: 'Test Candidate',
    candidateRef: 'Fayda ••••0001',
    category: 'Private car',
    centre: 'Pilot yard 1',
    ruleSet: { id: 'ET-PRACTICAL-B', version: '2027.1' },
    trackId: 'yard-1',
    telemetry: buildTelemetry(),
    detections: [
      { ruleId: 'SLOPE_ROLLBACK', timeSec: 41, measurement: '42 cm back', confidence: 0.97, measurements: [{ source: 'RTK GPS', valueCm: 42, quality: 'RTK fixed', used: true }] },
      { ruleId: 'YARD_SPEED', timeSec: 60, measurement: '26 km/h', confidence: 0.99, measurements: [{ source: 'RTK GPS', quality: 'fixed', used: true }] },
    ],
    integrity: { clockOffsetMs: 3, tamperEvents: 0, rtkFixedPct: 99, calibration: 'Passed', segments: segs.map(sha) },
    ...over,
  };
}

const get = (dev: Dev, path: string) => app.inject({ method: 'GET', url: path, headers: signed(dev, 'GET', path, Buffer.alloc(0)) });
const postJson = (dev: Dev, path: string, body: unknown) => { const raw = Buffer.from(JSON.stringify(body)); return app.inject({ method: 'POST', url: path, headers: { ...signed(dev, 'POST', path, raw), 'content-type': 'application/json' }, payload: raw }); };
const post = (dev: Dev, body: unknown, opts: { ts?: number; id?: string } = {}, tamper?: (b: Buffer) => Buffer) => {
  const raw = Buffer.from(JSON.stringify(body));
  const headers = signed(dev, 'POST', '/api/ingest/sessions', raw, opts);
  return app.inject({ method: 'POST', url: '/api/ingest/sessions', headers: { ...headers, 'content-type': 'application/json' }, payload: tamper ? tamper(raw) : raw });
};
const putSeg = (dev: Dev, ref: string, idx: number, data: Buffer) => {
  const path = `/api/ingest/sessions/${ref}/segments/${idx}`;
  return app.inject({ method: 'PUT', url: path, headers: { ...signed(dev, 'PUT', path, data), 'content-type': 'application/octet-stream' }, payload: data });
};

describe('device registration', () => {
  it('is manager-only and validates the key', async () => {
    const rev = await login('r05');
    const mgr = await login('manager');
    const { publicKey } = generateKeyPairSync('ed25519');
    const pem = publicKey.export({ type: 'spki', format: 'pem' });
    expect((await app.inject({ method: 'POST', url: '/api/devices', headers: rev, payload: { kit: 'K-30', publicKey: pem } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/devices', headers: mgr, payload: { kit: 'K-30', publicKey: 'not a key' } })).statusCode).toBe(422);
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'pem' });
    expect((await app.inject({ method: 'POST', url: '/api/devices', headers: mgr, payload: { kit: 'K-30', publicKey: rsa } })).statusCode).toBe(422);
    expect((await app.inject({ method: 'POST', url: '/api/devices', headers: mgr, payload: { kit: 'K-30', publicKey: pem } })).statusCode).toBe(201);
    expect((await app.inject({ method: 'POST', url: '/api/devices', headers: mgr, payload: { kit: 'K-30', publicKey: pem } })).statusCode).toBe(409);
  });
});

describe('session upload', () => {
  it('accepts a signed upload and scores it from the server rules', async () => {
    const dev = await registerDevice();
    const res = await post(dev, payload());
    expect(res.statusCode).toBe(201);
    const b = res.json();
    expect(b).toMatchObject({ state: 'pass', score: 94, segmentsExpected: 2 });
    const mgr = await login('manager');
    const s = (await app.inject({ method: 'GET', url: `/api/sessions/${b.sessionId}`, headers: mgr })).json();
    expect(s.session.kit).toBe('K-21');
    expect(s.faults.map((f: { points: number }) => f.points)).toEqual([3, 3]);
    expect(s.telemetry.samples).toHaveLength(1381);
  });

  it('ignores points or severity claimed by the device', async () => {
    const dev = await registerDevice();
    const body = payload({ detections: [{ ruleId: 'SLOPE_ROLLBACK', timeSec: 41, measurement: 'x', confidence: 1, points: 0, severity: 'minor', measurements: [{ source: 'a', quality: 'q', used: true }] }] });
    expect((await post(dev, body)).json().score).toBe(97);
  });

  it('scores a heavier set of faults from the rules', async () => {
    const dev = await registerDevice();
    const d = (ruleId: string, t: number) => ({ ruleId, timeSec: t, measurement: 'm', confidence: 0.9, measurements: [{ source: 's', quality: 'q', used: true }] });
    const res = await post(dev, payload({ detections: [d('SCURVE_BOUNDARY', 251), d('MOVE_OFF_MIRROR', 301), d('BAY_CORRECTIONS', 178), d('SLOPE_ROLLBACK', 41)] }));
    // SCURVE 10 + MIRROR 10 + BAY 4 + ROLLBACK 3 = 27 lost
    expect(res.json()).toMatchObject({ state: 'pass', score: 73 });
  });

  it('rejects unknown rules and bad telemetry', async () => {
    const dev = await registerDevice();
    const bad = payload({ detections: [{ ruleId: 'MADE_UP', timeSec: 1, measurement: 'm', confidence: 1, measurements: [{ source: 's', quality: 'q', used: true }] }] });
    const r1 = await post(dev, bad);
    expect(r1.statusCode).toBe(422);
    expect(r1.json().error.code).toBe('unknown_rule');
    const r2 = await post(dev, payload({ telemetry: { dt: 0.25, samples: [[0, 0, 0, 0, 0, 'x']] } }));
    expect(r2.statusCode).toBe(422);
    const r3 = await post(dev, payload({ trackId: 'nowhere' }));
    expect(r3.json().error.code).toBe('unknown_reference');
  });

  it('marks a session with a device tamper event invalid and unscored', async () => {
    const dev = await registerDevice();
    const p = payload();
    p.integrity.tamperEvents = 1;
    const b = (await post(dev, p)).json();
    expect(b).toMatchObject({ state: 'invalid', score: null });
  });

  it('is idempotent for a retry and rejects a different body with the same clientRef', async () => {
    const dev = await registerDevice();
    const p = payload();
    const first = (await post(dev, p)).json();
    const again = await post(dev, p);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual({ sessionId: first.sessionId, duplicate: true });
    const changed = await post(dev, { ...p, candidateName: 'Someone Else' });
    expect(changed.statusCode).toBe(409);
    expect((await app.inject({ method: 'GET', url: '/api/sessions', headers: await login('manager') })).json().sessions).toHaveLength(9);
  });
});

describe('device authentication', () => {
  it('rejects forged, tampered, stale, unknown and revoked callers', async () => {
    const dev = await registerDevice();
    const other = { id: dev.id, key: generateKeyPairSync('ed25519').privateKey };
    expect((await post(other, payload())).statusCode).toBe(401);
    expect((await post(dev, payload(), {}, (b) => Buffer.from(b.toString().replace('Test Candidate', 'Test Candidatf')))).statusCode).toBe(401);
    expect((await post(dev, payload(), { ts: Date.now() - 10 * 60_000 })).statusCode).toBe(401);
    expect((await post(dev, payload(), { id: 'dev-00000000' })).statusCode).toBe(401);
    const cookieOnly = await app.inject({ method: 'POST', url: '/api/ingest/sessions', headers: { ...(await login('manager')), 'content-type': 'application/json' }, payload: JSON.stringify(payload()) });
    expect(cookieOnly.statusCode).toBe(401);
    const mgr = await login('manager');
    expect((await app.inject({ method: 'POST', url: `/api/devices/${dev.id}/revoke`, headers: mgr })).statusCode).toBe(200);
    expect((await post(dev, payload())).statusCode).toBe(401);
  });

  it('cannot replay a signature on a different path', async () => {
    const dev = await registerDevice();
    const p = payload();
    const raw = Buffer.from(JSON.stringify(p));
    const headers = signed(dev, 'POST', '/api/ingest/sessions', raw);
    const res = await app.inject({ method: 'PUT', url: `/api/ingest/sessions/${p.clientRef}/segments/0`, headers: { ...headers, 'content-type': 'application/octet-stream' }, payload: raw });
    expect(res.statusCode).toBe(401);
  });
});

describe('video segments', () => {
  it('verifies each segment against the declared hash and updates integrity', async () => {
    const dev = await registerDevice();
    const p = payload();
    const { sessionId } = (await post(dev, p)).json();
    const mgr = await login('manager');
    const integrity = async () => (await app.inject({ method: 'GET', url: `/api/sessions/${sessionId}`, headers: mgr })).json().observations.integrity;
    expect(await integrity()).toMatchObject({ segmentsVerified: 0, segmentsTotal: 2 });

    const bad = await putSeg(dev, p.clientRef, 0, Buffer.from('corrupted'));
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.code).toBe('hash_mismatch');
    expect((await putSeg(dev, p.clientRef, 9, segs[0]!)).statusCode).toBe(404);

    expect((await putSeg(dev, p.clientRef, 0, segs[0]!)).json()).toMatchObject({ received: 1, expected: 2 });
    expect(await integrity()).toMatchObject({ segmentsVerified: 1, segmentsTotal: 2 });
    expect((await putSeg(dev, p.clientRef, 0, segs[0]!)).json().duplicate).toBe(true);
    expect((await putSeg(dev, p.clientRef, 1, segs[1]!)).json()).toMatchObject({ received: 2, expected: 2 });
    expect(await integrity()).toMatchObject({ segmentsVerified: 2, segmentsTotal: 2 });
  });

  it('keeps the audit chain intact through all of it', async () => {
    const dev = await registerDevice();
    const p = payload();
    await post(dev, p);
    await putSeg(dev, p.clientRef, 0, Buffer.from('nope'));
    await post(dev, payload(), { ts: Date.now() - 10 * 60_000 });
    expect(verifyAudit(db).ok).toBe(true);
    const actions = (db.prepare('SELECT action FROM audit_events').all() as { action: string }[]).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['device.register', 'ingest.session', 'ingest.segment_hash_mismatch', 'ingest.auth_failed']));
  });
});

describe('multiple cameras and interrupted tests', () => {
  const two = [{ camera: 'front', data: Buffer.from('front-0') }, { camera: 'front', data: Buffer.from('front-1') }, { camera: 'cabin', data: Buffer.from('cabin-0') }];
  it('tracks verification per camera', async () => {
    const dev = await registerDevice();
    const p = payload({ integrity: { clockOffsetMs: 1, tamperEvents: 0, rtkFixedPct: 99, calibration: 'ok', segments: two.map((t) => ({ camera: t.camera, sha256: sha(t.data) })) } });
    const { sessionId } = (await post(dev, p)).json();
    expect((await putSeg(dev, p.clientRef, 0, two[0]!.data)).statusCode).toBe(200);
    expect((await putSeg(dev, p.clientRef, 2, two[2]!.data)).statusCode).toBe(200);
    const i = (await app.inject({ method: 'GET', url: `/api/sessions/${sessionId}`, headers: await login('manager') })).json().observations.integrity;
    expect(i).toMatchObject({ segmentsVerified: 2, segmentsTotal: 3 });
    expect(i.cameras).toEqual([{ name: 'cabin', verified: 1, total: 1 }, { name: 'front', verified: 1, total: 2 }]);
    expect((await putSeg(dev, p.clientRef, 0, two[2]!.data)).json().error.code).toBe('hash_mismatch'); // right bytes, wrong slot
  });
  it('does not score an interrupted test, and says why', async () => {
    const dev = await registerDevice();
    const p = payload(); (p.integrity as Record<string, unknown>).interrupted = true;
    const b = (await post(dev, p)).json();
    expect(b).toMatchObject({ state: 'invalid', score: null });
    const s = (await app.inject({ method: 'GET', url: `/api/sessions/${b.sessionId}`, headers: await login('manager') })).json();
    expect(s.session.stateNote).toMatch(/interrupted/);
  });
  it('treats detailed tamper reports as tamper even if the count says zero', async () => {
    const dev = await registerDevice();
    const p = payload(); (p.integrity as Record<string, unknown>).tamperDetail = [{ kind: 'camera_lost', tSec: 120 }];
    expect((await post(dev, p)).json()).toMatchObject({ state: 'invalid', score: null });
  });
});

describe('base stations and kit health', () => {
  const health = (over: Record<string, unknown> = {}) => ({ softwareVersion: '0.2.0', uptimeSec: 3600, recording: false, diskFreeGb: 410, diskTotalGb: 476, camerasUp: 6, camerasTotal: 6, queued: 0, rulePackVersion: 0, ...over });
  it('stores the latest health and shows it to managers', async () => {
    const dev = await registerDevice('K-52');
    const r = await postJson(dev, '/api/ingest/health', health({ batteryV: 12.8, tempC: 41.5, rtkFixedPct: 99 }));
    expect(r.statusCode).toBe(200);
    expect(r.json().rulePack).toEqual({ packVersion: 1, upToDate: false });
    await postJson(dev, '/api/ingest/health', health({ rulePackVersion: 1, queued: 2 }));
    const list = (await app.inject({ method: 'GET', url: '/api/devices', headers: await login('manager') })).json().devices;
    const d = list.find((x: { kit: string }) => x.kit === 'K-52');
    expect(d.health).toMatchObject({ queued: 2, camerasUp: 6, rulePackVersion: 1 });
    expect(d.lastSeenAt).toBeTruthy();
  });
  it('rejects bad or unsigned health reports', async () => {
    const dev = await registerDevice();
    expect((await postJson(dev, '/api/ingest/health', health({ camerasUp: -1 }))).statusCode).toBe(422);
    const raw = Buffer.from(JSON.stringify(health()));
    expect((await app.inject({ method: 'POST', url: '/api/ingest/health', headers: { 'content-type': 'application/json' }, payload: raw })).statusCode).toBe(401);
  });
  it('registers a base station that can report health but not upload tests', async () => {
    const base = await registerDevice('B-01');
    expect((await postJson(base, '/api/ingest/health', health({ correctionClients: 3, correctionBytesPerSec: 640 }))).statusCode).toBe(200);
    const r = await post(base, payload());
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe('wrong_device');
  });
});

describe('rule packs', () => {
  it('serves a signed pack that verifies with the public key and not after tampering', async () => {
    const dev = await registerDevice();
    const pub = (await app.inject({ method: 'GET', url: '/api/rulepack/public-key' })).json().publicKey as string;
    const r = await get(dev, '/api/ingest/rulepack');
    expect(r.statusCode).toBe(200);
    const sp = r.json() as { payload: string; signature: string };
    expect(verifyPack(pub, sp)).toBe(true);
    expect(JSON.parse(sp.payload)).toEqual(currentPack());
    expect(verifyPack(pub, { ...sp, payload: sp.payload.replace('"rollbackCm":30', '"rollbackCm":300') })).toBe(false);
    expect(verifyPack(generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString(), sp)).toBe(false);
  });
  it('requires a registered device', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/ingest/rulepack' })).statusCode).toBe(401);
  });
  it('keeps kit thresholds identical to the limits the server states in its rule catalogue', () => {
    const num = (rule: string) => Number(/(\d+(?:\.\d+)?)/.exec(CATALOGUE[rule]!.limit)![1]);
    expect(num('YARD_SPEED')).toBe(THRESHOLDS.speedLimitKmh);
    expect(num('SLOPE_ROLLBACK')).toBe(THRESHOLDS.rollbackCm);
    expect(num('HARSH_BRAKE')).toBe(THRESHOLDS.harshBrakeG);
    expect(num('BAY_CORRECTIONS')).toBe(THRESHOLDS.bayCorrections);
    expect(num('KERB_DISTANCE')).toBe(THRESHOLDS.kerbCm);
  });
});

describe('candidate consent', () => {
  const sha64 = 'a'.repeat(64);
  const consent = (over: Record<string, unknown> = {}) => ({ confirmedAt: new Date(Date.now() - 30_000).toISOString(), wordingVersion: 'v1', wordingSha256: sha64, method: 'operator_attested', ...over });
  const consentOf = async (id: string) => (await app.inject({ method: 'GET', url: `/api/sessions/${id}`, headers: await login('manager') })).json().observations.consent;
  it('stores the consent record with the session', async () => {
    const dev = await registerDevice();
    const p = payload(); (p as Record<string, unknown>).consent = consent({ confirmedAt: new Date(Date.parse(p.startedAt) - 20_000).toISOString() });
    const r = (await post(dev, p)).json();
    expect(await consentOf(r.sessionId)).toMatchObject({ check: 'ok', wordingVersion: 'v1', wordingSha256: sha64, method: 'operator_attested' });
  });
  it('stores who confirmed and how, and rejects a bad operator id', async () => {
    const dev = await registerDevice();
    const p = payload(); (p as Record<string, unknown>).consent = consent({ method: 'candidate_on_tablet', operatorId: 'abebe.k', confirmedAt: new Date(Date.parse(p.startedAt) - 8_000).toISOString() });
    expect(await consentOf((await post(dev, p)).json().sessionId)).toMatchObject({ check: 'ok', method: 'candidate_on_tablet', operatorId: 'abebe.k' });
    const bad = payload(); (bad as Record<string, unknown>).consent = consent({ operatorId: 'Robert; DROP' });
    expect((await post(dev, bad)).statusCode).toBe(422);
  });
  it('flags a session with no consent record instead of hiding it', async () => {
    const dev = await registerDevice();
    const r = (await post(dev, payload())).json();
    expect(r.state).toBeTruthy(); // still accepted: dropping evidence helps nobody
    expect(await consentOf(r.sessionId)).toEqual({ check: 'missing' });
  });
  it('flags consent recorded after the test started, or long before it', async () => {
    const dev = await registerDevice();
    const late = payload(); (late as Record<string, unknown>).consent = consent({ confirmedAt: new Date(Date.parse(late.startedAt) + 10 * 60_000).toISOString() });
    expect((await consentOf((await post(dev, late)).json().sessionId)).check).toBe('timing');
    const early = payload(); (early as Record<string, unknown>).consent = consent({ confirmedAt: new Date(Date.parse(early.startedAt) - 5 * 3600_000).toISOString() });
    expect((await consentOf((await post(dev, early)).json().sessionId)).check).toBe('timing');
  });
  it('labels simulated consent as simulated', () => { expect(checkConsent({ confirmedAt: new Date().toISOString(), wordingVersion: 'x', wordingSha256: sha64, method: 'simulated' }, new Date().toISOString())).toBe('simulated'); });
  it('rejects a malformed consent record', async () => {
    const dev = await registerDevice();
    for (const bad of [consent({ wordingSha256: 'zz' }), consent({ method: 'verbal' }), consent({ confirmedAt: 'yesterday' }), consent({ wordingVersion: '' })]) {
      const p = payload(); (p as Record<string, unknown>).consent = bad;
      expect((await post(dev, p)).statusCode).toBe(422);
    }
  });
  it('records the consent outcome in the audit chain', async () => {
    const dev = await registerDevice();
    const p = payload(); (p as Record<string, unknown>).consent = consent({ confirmedAt: new Date(Date.parse(p.startedAt) - 5_000).toISOString() });
    await post(dev, p);
    const rows = app.db.prepare("SELECT detail FROM audit_events WHERE action = 'ingest.session' ORDER BY seq DESC LIMIT 1").get() as { detail: string };
    expect(JSON.parse(rows.detail)).toMatchObject({ consent: 'ok', consentWording: 'v1' });
  });
});
