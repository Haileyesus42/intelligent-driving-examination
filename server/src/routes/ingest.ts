import { DomainError, scoreSession, type ResultState } from '@fetena/shared';
import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { appendAudit } from '../audit.js';
import { buildFaults, checkConsent, ingestBody, manifest } from '../ingest.js';
import { getRuleSet } from '../repo.js';
import { CATALOGUE } from '../seed/data.js';
import { currentPack, signPack } from '../rulepack.js';

const MAX_SKEW_MS = 5 * 60_000;
const MAX_JSON = 8 * 1024 * 1024;
const MAX_SEGMENT = 25 * 1024 * 1024;

const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const unauthorized = () => new DomainError('device_auth_failed', 'Device authentication failed', 401);

interface DeviceRow { id: string; kit: string; public_key: string; status: 'active' | 'revoked' }

/**
 * A device proves who it is by signing  METHOD \n PATH \n TIMESTAMP \n SHA256(body)  with its Ed25519 private key.
 * The private key never leaves the device. The server holds only the public key.
 */
function authenticateDevice(app: FastifyInstance, req: FastifyRequest, body: Buffer): DeviceRow {
  const id = String(req.headers['x-device-id'] ?? '');
  const ts = String(req.headers['x-timestamp'] ?? '');
  const sig = String(req.headers['x-signature'] ?? '');
  const dev = id ? (app.db.prepare('SELECT id, kit, public_key, status FROM devices WHERE id = ?').get(id) as DeviceRow | undefined) : undefined;
  if (!dev || !/^\d{10,16}$/.test(ts) || !sig) throw unauthorized();
  const path = req.url.split('?')[0]!;
  const canonical = `${req.method}\n${path}\n${ts}\n${sha256(body)}`;
  let ok = false;
  try { ok = verify(null, Buffer.from(canonical), createPublicKey(dev.public_key), Buffer.from(sig, 'base64')); } catch { ok = false; }
  const fresh = Math.abs(Date.now() - Number(ts)) <= MAX_SKEW_MS;
  if (!ok || !fresh || dev.status !== 'active') {
    // Only log for known devices, so anonymous traffic cannot flood the audit log.
    appendAudit(app.db, { actorId: dev.id, actorRole: 'device', action: 'ingest.auth_failed', entity: `device:${dev.id}`, detail: { reason: !ok ? 'bad_signature' : !fresh ? 'stale_timestamp' : 'revoked' } });
    throw unauthorized();
  }
  app.db.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?').run(new Date().toISOString(), dev.id);
  return dev;
}

export async function ingestRoutes(app: FastifyInstance): Promise<void> {
  // Signatures cover the exact bytes sent, so these routes receive the raw body and parse it themselves.
  app.addContentTypeParser(['application/json', 'application/octet-stream'], { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
  const limited = { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };

  app.post('/api/ingest/sessions', { ...limited, bodyLimit: MAX_JSON }, async (req, reply) => {
    const raw = (req.body ?? Buffer.alloc(0)) as Buffer;
    const dev = authenticateDevice(app, req, raw);

    let json: unknown;
    try { json = JSON.parse(raw.toString('utf8')); } catch { throw new DomainError('invalid_json', 'Body is not valid JSON', 400); }
    const p = ingestBody.parse(json);
    const bodyHash = sha256(raw);

    const prior = app.db.prepare('SELECT id, body_hash FROM sessions WHERE device_id = ? AND client_ref = ?').get(dev.id, p.clientRef) as { id: string; body_hash: string } | undefined;
    if (prior) {
      if (prior.body_hash !== bodyHash) throw new DomainError('conflict', 'This clientRef was already used with different content', 409);
      return reply.code(200).send({ sessionId: prior.id, duplicate: true });
    }

    const started = Date.parse(p.startedAt);
    if (started > Date.now() + MAX_SKEW_MS) throw new DomainError('invalid_time', 'startedAt is in the future', 422);
    const last = p.telemetry.samples[p.telemetry.samples.length - 1]![0];
    if (p.detections.some((d) => d.timeSec > last + 1)) throw new DomainError('invalid_detection', 'A detection is after the end of the telemetry', 422);
    if (!app.db.prepare('SELECT 1 FROM tracks WHERE id = ?').get(p.trackId)) throw new DomainError('unknown_reference', `Unknown track ${p.trackId}`, 422);
    const rules = (() => { try { return getRuleSet(app.db, p.ruleSet.id, p.ruleSet.version); } catch { throw new DomainError('unknown_reference', `Unknown rule set ${p.ruleSet.id}@${p.ruleSet.version}`, 422); } })();
    let faults;
    try { faults = buildFaults(p.detections, CATALOGUE); } catch (e) { throw new DomainError('unknown_rule', e instanceof Error ? e.message : 'Unknown rule', 422); }

    if (dev.kit.startsWith('B-')) throw new DomainError('wrong_device', 'A base station cannot upload tests', 403);
    const tampered = p.integrity.tamperEvents > 0 || p.integrity.tamperDetail.length > 0;
    const unscored = tampered || p.integrity.interrupted;
    const result = unscored ? null : scoreSession(rules, faults);
    const state: ResultState = unscored ? 'invalid' : result!.passed ? 'pass' : 'fail';
    const note = p.integrity.interrupted
      ? 'The test was interrupted before it finished (for example power loss). No automatic score. A free re-test should be offered.'
      : tampered ? 'The device reported a tamper event. Manual review required; no automatic score.' : null;
    const segs = manifest(p.integrity.segments);

    const out = app.db.transaction(() => {
      const n = (app.db.prepare("SELECT COALESCE(MAX(CAST(SUBSTR(id, 3) AS INTEGER)), 0) AS m FROM sessions").get() as { m: number }).m + 1;
      const id = `S-${String(n).padStart(4, '0')}`;
      const consentCheck = checkConsent(p.consent, p.startedAt);
      const observations = {
        ...p.observations,
        consent: p.consent ? { ...p.consent, check: consentCheck } : { check: consentCheck },
        integrity: { tamperDetail: p.integrity.tamperDetail, segmentsVerified: 0, segmentsTotal: segs.length, signaturesValid: 1, signaturesTotal: 1, clockOffsetMs: p.integrity.clockOffsetMs, tamperEvents: p.integrity.tamperEvents, rtkFixedPct: p.integrity.rtkFixedPct, calibration: p.integrity.calibration },
      };
      app.db.prepare(
        `INSERT INTO sessions (id, started_at, candidate_name, candidate_ref, category, kit, centre, state, state_note, first_score, score,
           rule_set_id, rule_set_version, track_id, observations, telemetry, device_id, client_ref, body_hash, received_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(id, p.startedAt, p.candidateName, p.candidateRef, p.category, dev.kit, p.centre, state,
        note,
        result?.total ?? null, result?.total ?? null, rules.id, rules.version, p.trackId,
        JSON.stringify(observations), JSON.stringify(p.telemetry), dev.id, p.clientRef, bodyHash, new Date().toISOString());
      const insF = app.db.prepare(
        `INSERT INTO faults (session_id, id, rule_id, domain, severity, points, time_sec, title, measurement, limit_text, source, confidence, tip,
           status, status_note, tolerance_cm, measurements) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      for (const f of faults) insF.run(id, f.id, f.ruleId, f.domain, f.severity, f.points, f.timeSec, f.title, f.measurement, f.limit, f.source, f.confidence, f.tip, f.status, null, f.toleranceCm ?? null, JSON.stringify(f.measurements));
      const insS = app.db.prepare('INSERT INTO session_segments (session_id, idx, sha256, camera) VALUES (?,?,?,?)');
      segs.forEach((g, i) => insS.run(id, i, g.sha256, g.camera));
      appendAudit(app.db, { actorId: dev.id, actorRole: 'device', action: 'ingest.session', entity: `session:${id}`, detail: { kit: dev.kit, clientRef: p.clientRef, state, faults: faults.length, segments: segs.length, interrupted: p.integrity.interrupted, consent: consentCheck, consentWording: p.consent?.wordingVersion ?? null } });
      return id;
    })();

    return reply.code(201).send({ sessionId: out, state, score: result?.total ?? null, segmentsExpected: segs.length });
  });

  app.put('/api/ingest/sessions/:clientRef/segments/:idx', { ...limited, bodyLimit: MAX_SEGMENT }, async (req, reply) => {
    const raw = (req.body ?? Buffer.alloc(0)) as Buffer;
    const dev = authenticateDevice(app, req, raw);
    const { clientRef, idx } = z.object({ clientRef: z.string().uuid(), idx: z.coerce.number().int().min(0).max(4999) }).parse(req.params);
    const seg = app.db.prepare(
      `SELECT s.id AS session_id, g.sha256, g.received_at FROM sessions s JOIN session_segments g ON g.session_id = s.id
       WHERE s.device_id = ? AND s.client_ref = ? AND g.idx = ?`,
    ).get(dev.id, clientRef, idx) as { session_id: string; sha256: string; received_at: string | null } | undefined;
    if (!seg) throw new DomainError('not_found', 'No such segment in this session manifest', 404);
    if (raw.length === 0) throw new DomainError('empty_segment', 'Segment is empty', 422);
    if (sha256(raw) !== seg.sha256) {
      appendAudit(app.db, { actorId: dev.id, actorRole: 'device', action: 'ingest.segment_hash_mismatch', entity: `session:${seg.session_id}`, detail: { idx } });
      throw new DomainError('hash_mismatch', 'Segment does not match the hash declared in the session upload', 422);
    }
    if (!seg.received_at) {
      const dir = join(app.cfg.SEGMENT_DIR, seg.session_id);
      mkdirSync(dir, { recursive: true });
      const tmp = join(dir, `${idx}.${randomUUID()}.tmp`);
      await writeFile(tmp, raw);
      await rename(tmp, join(dir, String(idx)));
      app.db.prepare('UPDATE session_segments SET bytes = ?, received_at = ? WHERE session_id = ? AND idx = ?').run(raw.length, new Date().toISOString(), seg.session_id, idx);
    }
    const c = app.db.prepare('SELECT COUNT(*) AS total, COUNT(received_at) AS got FROM session_segments WHERE session_id = ?').get(seg.session_id) as { total: number; got: number };
    if (c.got === c.total && !seg.received_at) {
      appendAudit(app.db, { actorId: dev.id, actorRole: 'device', action: 'ingest.video_complete', entity: `session:${seg.session_id}`, detail: { segments: c.total } });
    }
    return reply.code(200).send({ sessionId: seg.session_id, received: c.got, expected: c.total, duplicate: !!seg.received_at });
  });

  const healthBody = z.object({
    softwareVersion: z.string().trim().min(1).max(30),
    uptimeSec: z.number().finite().min(0),
    recording: z.boolean(),
    batteryV: z.number().finite().min(0).max(40).optional(),
    tempC: z.number().finite().min(-40).max(150).optional(),
    diskFreeGb: z.number().finite().min(0),
    diskTotalGb: z.number().finite().min(0),
    fixQuality: z.number().int().min(0).max(9).optional(),
    rtkFixedPct: z.number().finite().min(0).max(100).optional(),
    camerasUp: z.number().int().min(0).max(32),
    camerasTotal: z.number().int().min(0).max(32),
    queued: z.number().int().min(0),
    lastTestAt: z.string().datetime().optional(),
    rulePackVersion: z.number().int().min(0).optional(),
    network: z.enum(['unmetered', 'metered', 'offline']).optional(),
    /** Base stations report their correction stream here. */
    correctionClients: z.number().int().min(0).optional(),
    correctionBytesPerSec: z.number().finite().min(0).optional(),
  });

  // Latest health only: kits report often, and a history table would grow without bound. The audit log is for decisions, not heartbeats.
  app.post('/api/ingest/health', { ...limited, bodyLimit: 64 * 1024 }, async (req) => {
    const raw = (req.body ?? Buffer.alloc(0)) as Buffer;
    const dev = authenticateDevice(app, req, raw);
    let json: unknown;
    try { json = JSON.parse(raw.toString('utf8')); } catch { throw new DomainError('invalid_json', 'Body is not valid JSON', 400); }
    const h = healthBody.parse(json);
    app.db.prepare('INSERT INTO device_health (device_id, at, body) VALUES (?,?,?) ON CONFLICT(device_id) DO UPDATE SET at = excluded.at, body = excluded.body')
      .run(dev.id, new Date().toISOString(), JSON.stringify(h));
    const pack = currentPack();
    return { ok: true, rulePack: { packVersion: pack.packVersion, upToDate: h.rulePackVersion === pack.packVersion } };
  });

  app.get('/api/ingest/rulepack', limited, async (req) => {
    authenticateDevice(app, req, Buffer.alloc(0));
    return signPack(app.rulePack.key, currentPack());
  });
}
