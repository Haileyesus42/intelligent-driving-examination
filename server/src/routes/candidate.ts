import { DomainError, scoreSession, type Fault } from '@fetena/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { appendAudit } from '../audit.js';
import { formatCode, hashCode, idMatches, newCode, normaliseCode, signCandidateToken, verifyCandidateToken } from '../candidate.js';
import { addAppealEvent, getRuleSet, getSessionRow, loadFault, loadFaults } from '../repo.js';

const COOKIE = 'fetena_cand';
const TOKEN_MIN = 30;
const LOCK_MIN = 15, MAX_FAILS = 5;
const sid = z.object({ id: z.string().regex(/^S-\d{4}$/) });

const STAGE_TEXT: Record<string, { label: string; done: boolean }> = {
  review: { label: 'A reviewer is looking at it', done: false },
  challenged: { label: 'A reviewer is looking at it', done: false },
  escalated: { label: 'A reviewer is looking at it', done: false },
  upheld: { label: 'Reviewed: the fault stands', done: true },
  rejected: { label: 'Reviewed: the fault stands', done: true },
  approved: { label: 'Reviewed: the fault was removed and your score has been updated', done: true },
};

export async function candidateRoutes(app: FastifyInstance): Promise<void> {
  const secret = app.cfg.JWT_SECRET;
  const nowSec = () => Math.floor(Date.now() / 1000);
  const fail = { error: { code: 'bad_login', message: 'That code and ID did not match. Check them and try again.' } };

  // ---------------------------------------------------------------- staff: release a result to the candidate
  app.post('/api/sessions/:id/candidate-access', { preHandler: [app.authenticate, app.requireRole('manager')] }, async (req) => {
    const { id } = sid.parse(req.params);
    const row = getSessionRow(app.db, id);
    if (!row) throw new DomainError('not_found', 'Session not found', 404);
    if (row.state === 'scoring') throw new DomainError('not_ready', 'The result is not final yet', 409);
    const code = newCode();
    const now = Date.now(), day = 86_400_000;
    const issued = new Date(now).toISOString(), expires = new Date(now + app.cfg.CANDIDATE_LINK_DAYS * day).toISOString(), until = new Date(now + app.cfg.APPEAL_WINDOW_DAYS * day).toISOString();
    let appealUntil = until;
    app.db.transaction(() => {
      const had = app.db.prepare('SELECT appeal_until FROM candidate_access WHERE session_id = ?').get(id) as { appeal_until: string } | undefined;
      // The appeal window starts at first release. A new code must not move a legal deadline.
      if (had) appealUntil = had.appeal_until;
      app.db.prepare(
        `INSERT INTO candidate_access (session_id, code_hash, issued_by, issued_at, expires_at, appeal_until) VALUES (?,?,?,?,?,?)
         ON CONFLICT(session_id) DO UPDATE SET code_hash = excluded.code_hash, issued_by = excluded.issued_by, issued_at = excluded.issued_at,
           expires_at = excluded.expires_at, failed_attempts = 0, locked_until = NULL, last_login_at = NULL`,
      ).run(id, hashCode(secret, code), req.user.sub, issued, expires, appealUntil);
      appendAudit(app.db, { actorId: req.user.sub, actorRole: req.user.role, action: had ? 'candidate.access_reissued' : 'candidate.access_issued', entity: `session:${id}`, detail: { expiresAt: expires, appealUntil } });
    })();
    // The code is shown once, here. Only a keyed hash is stored.
    return { code: formatCode(code), expiresAt: expires, appealUntil };
  });

  app.get('/api/sessions/:id/candidate-access', { preHandler: [app.authenticate, app.requireRole('manager', 'auditor')] }, async (req) => {
    const { id } = sid.parse(req.params);
    const r = app.db.prepare('SELECT issued_at, expires_at, appeal_until, last_login_at, locked_until FROM candidate_access WHERE session_id = ?').get(id) as
      | { issued_at: string; expires_at: string; appeal_until: string; last_login_at: string | null; locked_until: string | null } | undefined;
    return { access: r ? { issuedAt: r.issued_at, expiresAt: r.expires_at, appealUntil: r.appeal_until, lastLoginAt: r.last_login_at, locked: !!r.locked_until && r.locked_until > new Date().toISOString() } : null };
  });

  // ---------------------------------------------------------------- candidate
  const limited = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  app.post('/api/candidate/login', limited, async (req, reply) => {
    const b = z.object({ code: z.string().max(40), id: z.string().max(60) }).safeParse(req.body);
    if (!b.success) return reply.code(401).send(fail);
    const code = normaliseCode(b.data.code);
    const row = code ? (app.db.prepare('SELECT * FROM candidate_access WHERE code_hash = ?').get(hashCode(secret, code)) as
      | { session_id: string; expires_at: string; failed_attempts: number; locked_until: string | null } | undefined) : undefined;
    if (!row) return reply.code(401).send(fail);
    const now = new Date().toISOString();
    if (row.locked_until && row.locked_until > now) return reply.code(429).send({ error: { code: 'locked', message: `Too many wrong tries. Try again in ${LOCK_MIN} minutes, or ask the centre.` } });
    if (row.expires_at < now) return reply.code(401).send({ error: { code: 'expired', message: 'This code has expired. Ask the centre for a new one.' } });
    const s = getSessionRow(app.db, row.session_id)!;
    if (!idMatches(s.candidate_ref, b.data.id)) {
      const n = row.failed_attempts + 1;
      app.db.prepare('UPDATE candidate_access SET failed_attempts = ?, locked_until = ? WHERE session_id = ?').run(n >= MAX_FAILS ? 0 : n, n >= MAX_FAILS ? new Date(Date.now() + LOCK_MIN * 60_000).toISOString() : null, row.session_id);
      appendAudit(app.db, { actorId: null, actorRole: 'candidate', action: n >= MAX_FAILS ? 'candidate.locked' : 'candidate.login_failed', entity: `session:${row.session_id}` });
      return reply.code(401).send(fail);
    }
    app.db.prepare('UPDATE candidate_access SET failed_attempts = 0, locked_until = NULL, last_login_at = ? WHERE session_id = ?').run(now, row.session_id);
    appendAudit(app.db, { actorId: row.session_id, actorRole: 'candidate', action: 'candidate.login', entity: `session:${row.session_id}` });
    reply.setCookie(COOKIE, signCandidateToken(secret, row.session_id, nowSec() + TOKEN_MIN * 60), { httpOnly: true, sameSite: 'strict', secure: app.cfg.COOKIE_SECURE, path: '/api/candidate', maxAge: TOKEN_MIN * 60 });
    return { ok: true };
  });

  app.post('/api/candidate/logout', async (_req, reply) => { reply.clearCookie(COOKIE, { path: '/api/candidate' }); return { ok: true }; });

  /** The signed-in candidate's session id, re-checked against the database every request, so a revoked or expired code stops working at once. */
  const who = (req: FastifyRequest): { sessionId: string; appealUntil: string } => {
    const sessionId = verifyCandidateToken(secret, req.cookies[COOKIE], nowSec());
    const a = sessionId ? (app.db.prepare('SELECT expires_at, appeal_until FROM candidate_access WHERE session_id = ?').get(sessionId) as { expires_at: string; appeal_until: string } | undefined) : undefined;
    if (!sessionId || !a || a.expires_at < new Date().toISOString()) throw new DomainError('unauthenticated', 'Sign in with your code to continue', 401);
    return { sessionId, appealUntil: a.appeal_until };
  };

  const report = (sessionId: string, appealUntil: string) => {
    const s = getSessionRow(app.db, sessionId)!;
    const rules = getRuleSet(app.db, s.rule_set_id, s.rule_set_version);
    const faults = loadFaults(app.db, sessionId);
    const scored = s.state === 'scoring' || s.state === 'invalid' ? null : scoreSession(rules, faults);
    const obs = s.observations ? (JSON.parse(s.observations) as { positives?: [number, string][]; consent?: { check: string; confirmedAt?: string; wordingVersion?: string; method?: string } }) : null;
    const ap = app.db.prepare('SELECT id, fault_id, stage, created_at FROM appeals WHERE session_id = ? ORDER BY created_at DESC LIMIT 1').get(sessionId) as { id: string; fault_id: number; stage: string; created_at: string } | undefined;
    const open = Date.now() < Date.parse(appealUntil);
    const canAppeal = !ap && open && (s.state === 'pass' || s.state === 'fail');
    const fv = (f: Fault) => ({ id: f.id, title: f.title, domain: f.domain, severity: f.severity, points: f.points, timeSec: f.timeSec, measurement: f.measurement, limit: f.limit, tip: f.tip, status: f.status, ...(f.statusNote ? { statusNote: f.statusNote } : {}) });
    return {
      reference: s.id, startedAt: s.started_at, centre: s.centre, category: s.category, name: s.candidate_name,
      state: s.state, stateNote: s.state === 'invalid' ? s.state_note : null,
      score: scored?.total ?? null, passMark: rules.passMark, passed: scored?.passed ?? null, failedByFault: scored?.failedByFault ?? false,
      domains: scored?.byDomain ?? [],
      faults: faults.map(fv),
      positives: (obs?.positives ?? []).map(([t, text]) => ({ timeSec: t, text })),
      consent: obs?.consent ? { check: obs.consent.check, confirmedAt: obs.consent.confirmedAt ?? null, wordingVersion: obs.consent.wordingVersion ?? null, method: obs.consent.method ?? null } : null,
      appeal: ap ? { id: ap.id, faultId: ap.fault_id, createdAt: ap.created_at, status: STAGE_TEXT[ap.stage]!.label, decided: STAGE_TEXT[ap.stage]!.done } : null,
      appealWindow: { until: appealUntil, open, canAppeal },
      requests: (app.db.prepare('SELECT id, kind, created_at, status FROM candidate_requests WHERE session_id = ? ORDER BY id').all(sessionId) as { id: number; kind: string; created_at: string; status: string }[]).map((r) => ({ id: r.id, kind: r.kind, createdAt: r.created_at, status: r.status })),
    };
  };

  app.get('/api/candidate/me', async (req, reply) => {
    const w = who(req);
    reply.header('cache-control', 'no-store');
    return report(w.sessionId, w.appealUntil);
  });

  app.post('/api/candidate/appeals', async (req) => {
    const w = who(req);
    const b = z.object({ faultId: z.number().int().min(1).max(500), text: z.string().trim().min(15, 'Please write at least a sentence (15 characters) about what you think was wrong').max(1000) }).parse(req.body);
    const s = getSessionRow(app.db, w.sessionId)!;
    if (s.state !== 'pass' && s.state !== 'fail') throw new DomainError('not_appealable', 'This result cannot be appealed', 409);
    if (Date.now() >= Date.parse(w.appealUntil)) throw new DomainError('window_closed', 'The time to ask for a review has passed', 409);
    if (app.db.prepare('SELECT 1 AS x FROM appeals WHERE session_id = ?').get(w.sessionId)) throw new DomainError('already_appealed', 'You have already asked for a review of this test', 409);
    const fault = loadFault(app.db, w.sessionId, b.faultId);
    if (!fault || fault.status !== 'confirmed') throw new DomainError('bad_fault', 'You can only ask for a review of a fault that is counted against you', 422);
    const reviewer = app.db.prepare(
      `SELECT u.id FROM users u WHERE u.role = 'reviewer'
       ORDER BY (SELECT COUNT(*) FROM appeals a WHERE a.reviewer_id = u.id AND a.stage IN ('review','challenged','escalated')), u.id LIMIT 1`,
    ).get() as { id: string } | undefined;
    if (!reviewer) throw new DomainError('unavailable', 'No reviewer is available right now. Please contact the centre.', 503);
    const id = app.db.transaction(() => {
      const n = (app.db.prepare("SELECT COALESCE(MAX(CAST(SUBSTR(id, 3) AS INTEGER)), 0) AS m FROM appeals").get() as { m: number }).m + 1;
      const aid = `A-${String(n).padStart(4, '0')}`;
      const at = new Date().toISOString();
      app.db.prepare(
        `INSERT INTO appeals (id, session_id, fault_id, stage, reviewer_id, second_reviewer_id, override, candidate_statements, reanalysis, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(aid, w.sessionId, fault.id, 'review', reviewer.id, null, null, JSON.stringify([{ faultId: fault.id, text: b.text }]), '[]', at, at);
      addAppealEvent(app.db, aid, `Candidate asked for a review of fault ${fault.id}`);
      addAppealEvent(app.db, aid, 'No automatic re-analysis has been run: that is not built yet. A reviewer will decide from the evidence');
      appendAudit(app.db, { actorId: w.sessionId, actorRole: 'candidate', action: 'candidate.appeal_created', entity: `appeal:${aid}`, detail: { sessionId: w.sessionId, faultId: fault.id } });
      return aid;
    })();
    return { ok: true, appealId: id };
  });

  app.post('/api/candidate/requests', async (req) => {
    const w = who(req);
    const b = z.object({ kind: z.enum(['withdraw_consent', 'delete_data', 'correct_details']), note: z.string().trim().max(1000).default('') }).parse(req.body);
    if ((app.db.prepare("SELECT COUNT(*) AS n FROM candidate_requests WHERE session_id = ? AND status = 'open'").get(w.sessionId) as { n: number }).n >= 3) {
      throw new DomainError('too_many', 'You already have open requests. The centre will reply to them first.', 409);
    }
    app.db.transaction(() => {
      const r = app.db.prepare('INSERT INTO candidate_requests (session_id, kind, note, created_at) VALUES (?,?,?,?)').run(w.sessionId, b.kind, b.note, new Date().toISOString());
      appendAudit(app.db, { actorId: w.sessionId, actorRole: 'candidate', action: 'candidate.request', entity: `request:${r.lastInsertRowid}`, detail: { kind: b.kind, sessionId: w.sessionId } });
    })();
    return { ok: true };
  });

  // ---------------------------------------------------------------- staff: handle candidate requests
  app.get('/api/candidate-requests', { preHandler: [app.authenticate, app.requireRole('manager', 'auditor')] }, async () => ({
    requests: app.db.prepare(
      `SELECT r.id, r.session_id AS sessionId, s.candidate_name AS candidateName, s.centre, r.kind, r.note, r.created_at AS createdAt, r.status,
              r.handled_at AS handledAt, r.handled_note AS handledNote
       FROM candidate_requests r JOIN sessions s ON s.id = r.session_id ORDER BY (r.status = 'open') DESC, r.id DESC LIMIT 200`,
    ).all(),
  }));

  app.post('/api/candidate-requests/:id/close', { preHandler: [app.authenticate, app.requireRole('manager')] }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().min(1) }).parse(req.params);
    const { note } = z.object({ note: z.string().trim().min(5, 'Say what was done (at least 5 characters)').max(1000) }).parse(req.body);
    const r = app.db.prepare("UPDATE candidate_requests SET status = 'closed', handled_by = ?, handled_at = ?, handled_note = ? WHERE id = ? AND status = 'open'").run(req.user.sub, new Date().toISOString(), note, id);
    if (r.changes === 0) throw new DomainError('not_found', 'No open request with that number', 404);
    appendAudit(app.db, { actorId: req.user.sub, actorRole: req.user.role, action: 'candidate.request_closed', entity: `request:${id}`, detail: { note } });
    return { ok: true };
  });
}
