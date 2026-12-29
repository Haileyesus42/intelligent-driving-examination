import { createHash } from 'node:crypto';
import type { DB } from './db.js';

export const GENESIS = '0'.repeat(64);

export interface AuditInput {
  actorId: string | null;
  actorRole: string | null;
  action: string;
  entity: string;
  detail?: Record<string, unknown>;
}

export interface AuditRow {
  seq: number;
  at: string;
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  entity: string;
  detail: string;
  prev_hash: string;
  hash: string;
}

const digest = (prev: string, r: Pick<AuditRow, 'at' | 'actor_id' | 'actor_role' | 'action' | 'entity' | 'detail'>): string =>
  createHash('sha256')
    .update(prev)
    .update('|')
    .update(JSON.stringify([r.at, r.actor_id, r.actor_role, r.action, r.entity, r.detail]))
    .digest('hex');

/**
 * Appends an event to the hash-chained audit log. Each hash covers the previous hash,
 * so editing or deleting any earlier row breaks every later hash.
 * Call inside the same transaction as the change being recorded.
 */
export function appendAudit(db: DB, e: AuditInput): AuditRow {
  const last = db.prepare('SELECT hash FROM audit_events ORDER BY seq DESC LIMIT 1').get() as { hash: string } | undefined;
  const prev = last?.hash ?? GENESIS;
  const row = {
    at: new Date().toISOString(),
    actor_id: e.actorId,
    actor_role: e.actorRole,
    action: e.action,
    entity: e.entity,
    detail: JSON.stringify(e.detail ?? {}),
  };
  const hash = digest(prev, row);
  const info = db
    .prepare('INSERT INTO audit_events (at, actor_id, actor_role, action, entity, detail, prev_hash, hash) VALUES (?,?,?,?,?,?,?,?)')
    .run(row.at, row.actor_id, row.actor_role, row.action, row.entity, row.detail, prev, hash);
  return { seq: Number(info.lastInsertRowid), ...row, prev_hash: prev, hash };
}

export interface AuditVerification {
  ok: boolean;
  count: number;
  headHash: string;
  brokenAtSeq?: number;
  reason?: string;
}

/** Recomputes the whole chain. Detects edited rows, deleted rows and re-ordered rows. */
export function verifyAudit(db: DB): AuditVerification {
  const rows = db.prepare('SELECT * FROM audit_events ORDER BY seq ASC').all() as AuditRow[];
  let prev = GENESIS;
  let expectSeq: number | null = null;
  for (const r of rows) {
    if (expectSeq !== null && r.seq !== expectSeq) return { ok: false, count: rows.length, headHash: prev, brokenAtSeq: r.seq, reason: 'a row is missing before this event' };
    if (r.prev_hash !== prev) return { ok: false, count: rows.length, headHash: prev, brokenAtSeq: r.seq, reason: 'previous hash does not match' };
    if (digest(prev, r) !== r.hash) return { ok: false, count: rows.length, headHash: prev, brokenAtSeq: r.seq, reason: 'event content was changed' };
    prev = r.hash;
    expectSeq = r.seq + 1;
  }
  return { ok: true, count: rows.length, headHash: prev };
}

export function listAudit(db: DB, limit: number): AuditRow[] {
  return db.prepare('SELECT * FROM audit_events ORDER BY seq DESC LIMIT ?').all(limit) as AuditRow[];
}
