import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { listAudit, verifyAudit } from '../audit.js';

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/oversight', { preHandler: [app.authenticate, app.requireRole('manager', 'auditor')] }, async () => {
    const r = app.db.prepare("SELECT body FROM oversight_snapshots WHERE id = 'pilot-1'").get() as { body: string } | undefined;
    return r ? JSON.parse(r.body) : { source: 'none' };
  });

  app.get('/api/audit', { preHandler: [app.authenticate, app.requireRole('auditor')] }, async (req) => {
    const { limit } = z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) }).parse(req.query);
    return { events: listAudit(app.db, limit).map((e) => ({ ...e, detail: JSON.parse(e.detail) })) };
  });

  app.get('/api/audit/verify', { preHandler: [app.authenticate, app.requireRole('auditor')] }, async () => verifyAudit(app.db));
}
