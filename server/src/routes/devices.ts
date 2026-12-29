import { DomainError } from '@fetena/shared';
import { createPublicKey, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { appendAudit } from '../audit.js';

const registerBody = z.object({
  kit: z.string().trim().regex(/^[KB]-\d{2,3}$/, 'Id looks like K-07 (car kit) or B-01 (base station)'),
  publicKey: z.string().max(2000),
});

export async function deviceRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/devices', { preHandler: [app.authenticate, app.requireRole('manager', 'auditor')] }, async () => ({
    devices: (app.db.prepare(
      `SELECT d.id, d.kit, d.status, d.created_at AS createdAt, d.last_seen_at AS lastSeenAt,
              (SELECT COUNT(*) FROM sessions s WHERE s.device_id = d.id) AS sessions,
              h.at AS healthAt, h.body AS healthBody
       FROM devices d LEFT JOIN device_health h ON h.device_id = d.id ORDER BY d.kit`).all() as { healthAt: string | null; healthBody: string | null }[])
      .map(({ healthAt, healthBody, ...d }) => ({ ...d, health: healthBody ? { at: healthAt, ...JSON.parse(healthBody) } : null })),
  }));

  app.post('/api/devices', { preHandler: [app.authenticate, app.requireRole('manager')] }, async (req, reply) => {
    const b = registerBody.parse(req.body);
    try {
      const k = createPublicKey(b.publicKey);
      if (k.asymmetricKeyType !== 'ed25519') throw new Error('not ed25519');
    } catch {
      throw new DomainError('invalid_key', 'publicKey must be an Ed25519 public key in PEM format', 422);
    }
    if (app.db.prepare('SELECT 1 FROM devices WHERE kit = ?').get(b.kit)) throw new DomainError('kit_exists', `Kit ${b.kit} is already registered`, 409);
    const id = `dev-${randomUUID().slice(0, 8)}`;
    app.db.transaction(() => {
      app.db.prepare("INSERT INTO devices (id, kit, public_key, status, created_at, created_by) VALUES (?,?,?,'active',?,?)").run(id, b.kit, b.publicKey, new Date().toISOString(), req.user.sub);
      appendAudit(app.db, { actorId: req.user.sub, actorRole: req.user.role, action: 'device.register', entity: `device:${id}`, detail: { kit: b.kit } });
    })();
    return reply.code(201).send({ id, kit: b.kit, status: 'active' });
  });

  app.post('/api/devices/:id/revoke', { preHandler: [app.authenticate, app.requireRole('manager')] }, async (req) => {
    const { id } = z.object({ id: z.string().regex(/^dev-[0-9a-f]{8}$/) }).parse(req.params);
    const r = app.db.transaction(() => {
      const info = app.db.prepare("UPDATE devices SET status = 'revoked' WHERE id = ?").run(id);
      if (info.changes === 0) throw new DomainError('not_found', 'Device not found', 404);
      appendAudit(app.db, { actorId: req.user.sub, actorRole: req.user.role, action: 'device.revoke', entity: `device:${id}` });
    });
    r();
    return { id, status: 'revoked' };
  });
}
