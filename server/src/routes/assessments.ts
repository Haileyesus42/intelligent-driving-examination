import { DomainError, scoreSession, type Fault, type RuleItem, type RuleSet } from '@fetena/shared';
import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { appendAudit } from '../audit.js';
import type { DB } from '../db.js';
import { getRuleSet, getSessionRow, loadDetailBlobs, loadFaults } from '../repo.js';
import { withLiveIntegrity } from './sessions.js';

/**
 * Independent scoring. Assessments are advisory: nothing here changes a fault, a score, an appeal or the candidate's report.
 * An assessor's responses are built field by field so that the candidate's identity and the system's result cannot slip in.
 */

const sessionParam = z.object({ id: z.string().regex(/^S-\d{4,}$/) });
const idParam = z.object({ id: z.string().regex(/^as-[0-9a-f]{12}$/) });
const assignBody = z.object({ assessorIds: z.array(z.string().max(40)).min(1).max(5).refine((a) => new Set(a).size === a.length, 'Assessors must be different') });
const draftBody = z.object({
  revision: z.number().int().min(0),
  entries: z.array(z.object({ ruleId: z.string().max(60), timeSec: z.number().min(0), note: z.string().trim().max(500).default('') })).max(100),
  note: z.string().trim().max(500).default(''),
});
const submitBody = z.object({ revision: z.number().int().min(0) });
const voidBody = z.object({ reason: z.string().trim().min(10).max(500) });

interface Row {
  id: string; session_id: string; assessor_id: string; status: 'draft' | 'submitted' | 'voided'; revision: number; note: string;
  assigned_at: string; submitted_at: string | null; total: number | null; passed: number | null;
}
interface EntryRow { rule_id: string; time_sec: number; note: string; points: number | null; domain: string | null; severity: string | null }

const notFound = () => new DomainError('not_found', 'Assessment not found', 404);
const locked = () => new DomainError('locked', 'This assessment has been submitted or withdrawn and cannot change', 409);
const stale = () => new DomainError('stale_revision', 'This assessment changed since you loaded it. Reload and try again', 409);

/** Another person's assessment looks exactly like one that does not exist. */
function ownRow(db: DB, req: FastifyRequest): Row {
  const { id } = idParam.parse(req.params);
  const row = db.prepare('SELECT * FROM assessments WHERE id = ? AND assessor_id = ?').get(id, req.user.sub) as Row | undefined;
  if (!row || row.status === 'voided') throw notFound();
  return row;
}
const entriesOf = (db: DB, id: string): EntryRow[] => db.prepare('SELECT * FROM assessment_entries WHERE assessment_id = ? ORDER BY n').all(id) as EntryRow[];

function sessionContext(db: DB, sessionId: string) {
  const session = getSessionRow(db, sessionId)!;
  const rules: RuleSet = getRuleSet(db, session.rule_set_id, session.rule_set_version);
  const { observations, telemetry } = loadDetailBlobs(session);
  return { session, rules, items: rules.items ?? [], observations, telemetry };
}

function writeEntries(db: DB, id: string, entries: { ruleId: string; timeSec: number; note: string; item?: RuleItem }[]): void {
  db.prepare('DELETE FROM assessment_entries WHERE assessment_id = ?').run(id);
  const ins = db.prepare('INSERT INTO assessment_entries (assessment_id, n, rule_id, time_sec, note, points, domain, severity) VALUES (?,?,?,?,?,?,?,?)');
  entries.forEach((e, n) => ins.run(id, n, e.ruleId, e.timeSec, e.note, e.item?.points ?? null, e.item?.domain ?? null, e.item?.severity ?? null));
}

export async function assessmentRoutes(app: FastifyInstance): Promise<void> {
  const as = (...roles: Parameters<FastifyInstance['requireRole']>) => ({ preHandler: [app.authenticate, app.requireRole(...roles)] });
  const db = app.db;

  app.get('/api/users', as('manager'), async (req) => {
    z.object({ role: z.literal('assessor') }).parse(req.query);
    return { users: db.prepare("SELECT id, display_name AS name FROM users WHERE role = 'assessor' ORDER BY display_name").all() };
  });

  app.post('/api/sessions/:id/assessments', as('manager'), async (req, reply) => {
    const { id } = sessionParam.parse(req.params);
    const { assessorIds } = assignBody.parse(req.body);
    const session = getSessionRow(db, id);
    if (!session) throw new DomainError('not_found', 'Session not found', 404);
    if ((session.state !== 'pass' && session.state !== 'fail') || !session.telemetry) throw new DomainError('session_not_scorable', 'Only a scored session with its drive data can be assessed', 422);
    const created = db.transaction(() => {
      const live = db.prepare("SELECT assessor_id FROM assessments WHERE session_id = ? AND status <> 'voided'").all(id) as { assessor_id: string }[];
      if (live.length + assessorIds.length > 5) throw new DomainError('too_many', 'A session can have at most 5 assessors', 409);
      return assessorIds.map((assessorId) => {
        if (!db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'assessor'").get(assessorId)) throw new DomainError('not_an_assessor', 'That user is not an assessor', 422);
        if (live.some((l) => l.assessor_id === assessorId)) throw new DomainError('already_assigned', 'That assessor already has this session', 409);
        const aid = `as-${randomUUID().replace(/-/g, '').slice(0, 12)}`;
        db.prepare("INSERT INTO assessments (id, session_id, assessor_id, status, assigned_by, assigned_at) VALUES (?,?,?,'draft',?,?)").run(aid, id, assessorId, req.user.sub, new Date().toISOString());
        appendAudit(db, { actorId: req.user.sub, actorRole: req.user.role, action: 'assessment.assign', entity: `assessment:${aid}`, detail: { sessionId: id, assessorId } });
        return { id: aid, assessorId, status: 'draft' as const };
      });
    })();
    return reply.code(201).send({ assessments: created });
  });

  app.get('/api/assessments', as('manager', 'auditor', 'assessor'), async (req) => {
    const own = req.user.role === 'assessor';
    const rows = db.prepare(
      `SELECT a.id, a.session_id AS sessionId, s.category, a.status, a.assigned_at AS assignedAt, a.submitted_at AS submittedAt, u.display_name AS assessorName
       FROM assessments a JOIN sessions s ON s.id = a.session_id JOIN users u ON u.id = a.assessor_id
       ${own ? "WHERE a.assessor_id = ? AND a.status <> 'voided'" : ''} ORDER BY a.assigned_at DESC, a.id`,
    ).all(...(own ? [req.user.sub] : [])) as { assessorName?: string }[];
    if (own) for (const r of rows) delete r.assessorName;
    return { assessments: rows };
  });

  app.get('/api/assessments/:id', as('assessor'), async (req) => {
    const a = ownRow(db, req);
    const { session, rules, items, observations, telemetry } = sessionContext(db, a.session_id);
    withLiveIntegrity(db, a.session_id, observations);
    const o = observations as { phases?: unknown; integrity?: { segmentsVerified: number; segmentsTotal: number; tamperEvents: number; rtkFixedPct: number } } | null;
    appendAudit(db, { actorId: req.user.sub, actorRole: req.user.role, action: 'assessment.view', entity: `assessment:${a.id}` });
    return {
      id: a.id,
      sessionId: a.session_id,
      category: session.category,
      status: a.status,
      revision: a.revision,
      rules: { id: rules.id, version: rules.version, passMark: rules.passMark, failOn: rules.failOn, domains: rules.domains, items },
      telemetry,
      trackId: session.track_id,
      phases: o?.phases ?? [],
      integrity: o?.integrity
        ? { segmentsVerified: o.integrity.segmentsVerified, segmentsTotal: o.integrity.segmentsTotal, tamperEvents: o.integrity.tamperEvents, rtkFixedPct: o.integrity.rtkFixedPct }
        : null,
      draft: { entries: entriesOf(db, a.id).map((e) => ({ ruleId: e.rule_id, timeSec: e.time_sec, note: e.note })), note: a.note },
    };
  });

  app.put('/api/assessments/:id/draft', as('assessor'), async (req) => {
    const b = draftBody.parse(req.body);
    return db.transaction(() => {
      const a = ownRow(db, req);
      if (a.status !== 'draft') throw locked();
      if (a.revision !== b.revision) throw stale();
      const { items, telemetry } = sessionContext(db, a.session_id);
      const t = telemetry as { dt: number; samples: unknown[] };
      const duration = (t.samples.length - 1) * t.dt;
      for (const e of b.entries) {
        if (!items.some((i) => i.ruleId === e.ruleId)) throw new DomainError('unknown_rule', `Unknown rule ${e.ruleId}`, 422);
        if (e.timeSec > duration) throw new DomainError('time_out_of_range', 'The evidence time is after the end of the test', 422);
      }
      writeEntries(db, a.id, b.entries);
      db.prepare('UPDATE assessments SET revision = revision + 1, note = ? WHERE id = ?').run(b.note, a.id);
      return { revision: a.revision + 1 };
    })();
  });

  app.post('/api/assessments/:id/submit', as('assessor'), async (req) => {
    const b = submitBody.parse(req.body);
    return db.transaction(() => {
      const a = ownRow(db, req);
      if (a.status !== 'draft') throw locked();
      if (a.revision !== b.revision) throw stale();
      const { rules, items } = sessionContext(db, a.session_id);
      const entries = entriesOf(db, a.id).map((e) => ({ ruleId: e.rule_id, timeSec: e.time_sec, note: e.note, item: items.find((i) => i.ruleId === e.rule_id)! }));
      // Scored by the same function as the system, from the points in this session's rule version.
      const result = scoreSession(rules, entries.map((e, n) => ({ id: n + 1, domain: e.item.domain, severity: e.item.severity, points: e.item.points, status: 'confirmed' }) as Fault));
      writeEntries(db, a.id, entries);
      db.prepare("UPDATE assessments SET status = 'submitted', submitted_at = ?, total = ?, passed = ? WHERE id = ?").run(new Date().toISOString(), result.total, result.passed ? 1 : 0, a.id);
      const sha256 = createHash('sha256').update(JSON.stringify([entries.map((e) => [e.ruleId, e.timeSec, e.note]), a.note])).digest('hex');
      appendAudit(db, { actorId: req.user.sub, actorRole: req.user.role, action: 'assessment.submit', entity: `assessment:${a.id}`, detail: { total: result.total, passed: result.passed, entries: entries.length, sha256 } });
      return { status: 'submitted' as const, total: result.total, passed: result.passed };
    })();
  });

  app.post('/api/assessments/:id/void', as('manager'), async (req) => {
    const { id } = idParam.parse(req.params);
    const { reason } = voidBody.parse(req.body);
    db.transaction(() => {
      const a = db.prepare('SELECT * FROM assessments WHERE id = ?').get(id) as Row | undefined;
      if (!a) throw notFound();
      // Submitted results stay: a manager must not be able to discard one that disagrees.
      if (a.status !== 'draft') throw locked();
      db.prepare("UPDATE assessments SET status = 'voided', voided_by = ?, voided_at = ?, void_reason = ? WHERE id = ?").run(req.user.sub, new Date().toISOString(), reason, id);
      appendAudit(db, { actorId: req.user.sub, actorRole: req.user.role, action: 'assessment.void', entity: `assessment:${id}`, detail: { reason } });
    })();
    return { status: 'voided' as const };
  });

  app.get('/api/sessions/:id/comparison', as('manager', 'auditor', 'assessor'), async (req) => {
    const { id } = sessionParam.parse(req.params);
    const own = req.user.role === 'assessor';
    const rows = db.prepare(
      `SELECT a.*, u.display_name AS name FROM assessments a JOIN users u ON u.id = a.assessor_id
       WHERE a.session_id = ? AND a.status <> 'voided' ORDER BY u.display_name, a.id`,
    ).all(id) as (Row & { name: string })[];
    if (own) {
      const mine = rows.find((r) => r.assessor_id === req.user.sub);
      if (!mine) throw new DomainError('not_found', 'Session not found', 404);
      if (mine.status !== 'submitted') throw new DomainError('submit_first', 'Submit your own assessment before comparing', 403);
    } else if (!getSessionRow(db, id)) {
      throw new DomainError('not_found', 'Session not found', 404);
    }
    const { session, rules, items } = sessionContext(db, id);
    const faults = loadFaults(db, id).filter((f) => f.status === 'confirmed');
    const scored = session.state === 'pass' || session.state === 'fail' ? scoreSession(rules, faults) : null;
    // A draft contributes nothing: its entries are never read here.
    const submitted = rows.map((r) => (r.status === 'submitted' ? entriesOf(db, r.id) : null));
    const ruleIds = [...new Set([...faults.map((f) => f.ruleId), ...submitted.flatMap((s) => s?.map((e) => e.rule_id) ?? [])])];
    const out = ruleIds.map((ruleId) => {
      const sys = faults.filter((f) => f.ruleId === ruleId);
      const system = sys.length ? { points: sys.reduce((n, f) => n + f.points, 0), timeSec: sys[0]!.timeSec } : null;
      const assessors = submitted.map((s) => {
        if (!s) return null;
        const hits = s.filter((e) => e.rule_id === ruleId);
        return { points: hits.reduce((n, e) => n + (e.points ?? 0), 0), times: hits.map((e) => e.time_sec) };
      });
      return {
        ruleId,
        title: items.find((i) => i.ruleId === ruleId)?.title ?? sys[0]?.title ?? ruleId,
        system,
        assessors,
        differs: assessors.some((a) => a !== null && a.points !== (system?.points ?? 0)),
      };
    });
    appendAudit(db, { actorId: req.user.sub, actorRole: req.user.role, action: 'comparison.view', entity: `session:${id}` });
    return {
      system: scored ? { total: scored.total, passed: scored.passed } : null,
      assessors: rows.map((r) => ({ assessmentId: r.id, ...(own ? {} : { name: r.name }), status: r.status, total: r.total, passed: r.passed === null ? null : !!r.passed })),
      items: out,
    };
  });
}
