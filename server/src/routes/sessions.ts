import { scoreSession, type Role } from '@fetena/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { appendAudit } from '../audit.js';
import {
  getRuleSet,
  getSessionRow,
  listSessionRows,
  listSessionRowsForReviewer,
  loadDetailBlobs,
  loadFaults,
  toSummary,
} from '../repo.js';
import { appealFor, isBlind, mayViewSession, SESSION_ROLES } from '../access.js';

/** For uploaded sessions, the verified-segment count comes from what the server actually received and hashed. */
export function withLiveIntegrity(db: import('../db.js').DB, id: string, obs: unknown): void {
  const o = obs as { integrity?: { segmentsVerified: number; segmentsTotal: number; cameras?: unknown } } | null;
  if (!o?.integrity) return;
  const rows = db.prepare('SELECT camera, COUNT(*) AS total, COUNT(received_at) AS got FROM session_segments WHERE session_id = ? GROUP BY camera ORDER BY camera').all(id) as { camera: string; total: number; got: number }[];
  if (rows.length === 0) return;
  o.integrity.segmentsTotal = rows.reduce((n, r) => n + r.total, 0);
  o.integrity.segmentsVerified = rows.reduce((n, r) => n + r.got, 0);
  o.integrity.cameras = rows.map((r) => ({ name: r.camera, verified: r.got, total: r.total }));
}

const idParam = z.object({ id: z.string().regex(/^S-\d{4,}$/) });

export async function sessionRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/sessions', { preHandler: [app.authenticate, app.requireRole(...SESSION_ROLES)] }, async (req) => {
    const role = req.user.role as Role;
    const blind = isBlind(role);
    const rows = blind ? listSessionRowsForReviewer(app.db, req.user.sub) : listSessionRows(app.db);
    return { sessions: rows.map((r) => toSummary(app.db, r, blind)) };
  });

  app.get('/api/sessions/:id', { preHandler: [app.authenticate, app.requireRole(...SESSION_ROLES)] }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const row = getSessionRow(app.db, id);
    if (!row || !mayViewSession(app.db, req.user, id)) {
      return reply.code(404).send({ error: { code: 'not_found', message: 'Session not found' } });
    }
    const blind = isBlind(req.user.role);
    const rules = getRuleSet(app.db, row.rule_set_id, row.rule_set_version);
    const faults = loadFaults(app.db, id);
    const { observations, telemetry } = loadDetailBlobs(row);
    withLiveIntegrity(app.db, id, observations);
    appendAudit(app.db, { actorId: req.user.sub, actorRole: req.user.role, action: 'session.view', entity: `session:${id}` });
    const appeal = appealFor(app.db, id);
    return {
      session: toSummary(app.db, row, blind),
      rules,
      faults,
      result: row.state === 'scoring' || row.state === 'invalid' ? null : scoreSession(rules, faults),
      observations,
      telemetry,
      trackId: row.track_id,
      appeal: appeal ? { id: appeal.id, stage: appeal.stage, faultId: appeal.faultId } : null,
    };
  });

  app.get('/api/tracks/:id', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { id } = z.object({ id: z.string().max(40) }).parse(req.params);
    const r = app.db.prepare('SELECT body FROM tracks WHERE id = ?').get(id) as { body: string } | undefined;
    if (!r) return reply.code(404).send({ error: { code: 'not_found', message: 'Track not found' } });
    reply.header('cache-control', 'private, max-age=3600').type('application/json');
    return r.body;
  });
}
