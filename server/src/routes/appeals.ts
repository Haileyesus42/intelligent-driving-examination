import { DomainError, REASON_LABELS, appealActionBody, transition, type Role } from '@fetena/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { appendAudit } from '../audit.js';
import {
  addAppealEvent,
  allowedActions,
  appealExtras,
  getAppealRow,
  getSessionRow,
  listAppealsFor,
  loadAppeal,
  loadFault,
  overturnFault,
  pickSecondReviewer,
  rescore,
  saveAppeal,
  toSummary,
} from '../repo.js';
import { isBlind, SESSION_ROLES } from '../access.js';
import { redactName } from '../candidate.js';

const idParam = z.object({ id: z.string().regex(/^A-\d{4}$/) });

const notFound = { error: { code: 'not_found', message: 'Appeal not found' } };

export async function appealRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/appeals', { preHandler: [app.authenticate, app.requireRole(...SESSION_ROLES)] }, async (req) => {
    const blind = isBlind(req.user.role as Role);
    return {
      appeals: listAppealsFor(app.db, req.user).map((a) => {
        const s = getSessionRow(app.db, a.sessionId)!;
        return { id: a.id, stage: a.stage, faultId: a.faultId, session: toSummary(app.db, s, blind) };
      }),
    };
  });

  app.get('/api/appeals/:id', { preHandler: [app.authenticate, app.requireRole(...SESSION_ROLES)] }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const a = loadAppeal(app.db, id);
    const allowed = a && (!isBlind(req.user.role) || a.reviewerId === req.user.sub || a.secondReviewerId === req.user.sub);
    if (!a || !allowed) return reply.code(404).send(notFound);
    const session = getSessionRow(app.db, a.sessionId)!;
    const fault = loadFault(app.db, a.sessionId, a.faultId)!;
    const u = app.db.prepare('SELECT id, display_name FROM users WHERE id IN (?, ?)').all(a.reviewerId, a.secondReviewerId ?? a.reviewerId) as { id: string; display_name: string }[];
    const name = (uid: string | null) => u.find((x) => x.id === uid)?.display_name ?? null;
    return {
      appeal: a,
      reviewerName: name(a.reviewerId),
      secondReviewerName: name(a.secondReviewerId),
      session: toSummary(app.db, session, isBlind(req.user.role)),
      fault,
      allowedActions: allowedActions(a, req.user),
      ...(() => {
        const x = appealExtras(app.db, id);
        // Blind reviewers must not learn who the candidate is, including from the candidate's own words.
        return isBlind(req.user.role) ? { ...x, candidateStatements: x.candidateStatements.map((c) => ({ ...c, text: redactName(c.text, session.candidate_name) })) } : x;
      })(),
    };
  });

  app.post('/api/appeals/:id/actions', { preHandler: [app.authenticate, app.requireRole(...SESSION_ROLES)] }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const action = appealActionBody.parse(req.body);
    const actor = { id: req.user.sub, role: req.user.role as Role };
    const who = req.user.name;

    const run = app.db.transaction(() => {
      const appeal = loadAppeal(app.db, id);
      const row = getAppealRow(app.db, id);
      if (!appeal || !row) throw new DomainError('not_found', 'Appeal not found', 404);
      if (isBlind(actor.role) && appeal.reviewerId !== actor.id && appeal.secondReviewerId !== actor.id) {
        throw new DomainError('not_found', 'Appeal not found', 404);
      }
      const fault = loadFault(app.db, appeal.sessionId, appeal.faultId)!;
      const t = transition(appeal, fault, action, actor);

      let next = t.appeal;
      let text: string;
      let drawn: { secondReviewerId: string; candidates: number } | undefined;
      switch (action.type) {
        case 'uphold':
          text = `${who} upheld fault ${fault.id}`;
          break;
        case 'propose':
          text = `${who} proposed an override (${REASON_LABELS[action.reasonCode]}); AI challenger objected`;
          break;
        case 'withdraw':
          text = `${who} withdrew the override; fault ${fault.id} upheld`;
          break;
        case 'escalate': {
          const second = pickSecondReviewer(app.db, appeal.reviewerId);
          if (!second) throw new DomainError('no_second_reviewer', 'No second reviewer is available. The override stays not in effect.', 409);
          next = { ...next, secondReviewerId: second.id };
          drawn = { secondReviewerId: second.id, candidates: second.of };
          text = 'Override escalated to a second reviewer (random, blind); not in effect';
          break;
        }
        case 'second_decide':
          text = action.decision === 'approve' ? `${who} approved the override; fault ${fault.id} removed` : `${who} rejected the override; fault ${fault.id} upheld`;
          break;
      }
      saveAppeal(app.db, next);
      addAppealEvent(app.db, id, text);
      let result: { score: number | null } = { score: null };
      if (t.overturnFault) {
        overturnFault(app.db, appeal.sessionId, appeal.faultId, 'Overturned by two reviewers after an AI challenge');
        result = { score: rescore(app.db, appeal.sessionId)?.total ?? null };
      }
      appendAudit(app.db, {
        actorId: actor.id,
        actorRole: actor.role,
        action: `appeal.${action.type}${action.type === 'second_decide' ? `.${action.decision}` : ''}`,
        entity: `appeal:${id}`,
        detail: { sessionId: appeal.sessionId, faultId: appeal.faultId, stage: next.stage, ...drawn, ...(result.score !== null ? { newScore: result.score } : {}) },
      });
      return { stage: next.stage };
    });

    try {
      return run();
    } catch (e) {
      if (e instanceof DomainError) {
        appendAudit(app.db, { actorId: actor.id, actorRole: actor.role, action: 'appeal.rejected_action', entity: `appeal:${id}`, detail: { attempted: action.type, code: e.code } });
        return reply.code(e.status).send({ error: { code: e.code, message: e.message } });
      }
      throw e;
    }
  });
}
