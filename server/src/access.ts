import type { Appeal, Role } from '@fetena/shared';
import type { DB } from './db.js';
import { loadAppeal } from './repo.js';

/** True for a staff token that carries an id and has not been signed out. Tokens without an id cannot be revoked, so they are refused. */
export function isLiveToken(db: DB, jti: unknown): boolean {
  return typeof jti === 'string' && !db.prepare('SELECT 1 FROM revoked_tokens WHERE token_id = ?').get(jti);
}

/** Reviewers and assessors see evidence but never the candidate's name, ID or test centre. */
export const isBlind = (role: Role): boolean => role === 'reviewer' || role === 'second_reviewer' || role === 'assessor';

/** Roles that use the session and appeal routes. Assessors read evidence only through their assessments. */
export const SESSION_ROLES: Role[] = ['manager', 'auditor', 'reviewer', 'second_reviewer'];

export function appealFor(db: DB, sessionId: string): Appeal | undefined {
  const r = db.prepare('SELECT id FROM appeals WHERE session_id = ? ORDER BY created_at DESC LIMIT 1').get(sessionId) as { id: string } | undefined;
  return r ? loadAppeal(db, r.id) : undefined;
}

/** Managers and auditors may open any session, a reviewer only one assigned by an appeal. Any other role gets nothing. */
export function mayViewSession(db: DB, user: { sub: string; role: Role }, sessionId: string): boolean {
  if (user.role === 'manager' || user.role === 'auditor') return true;
  if (user.role !== 'reviewer' && user.role !== 'second_reviewer') return false;
  const r = db
    .prepare('SELECT 1 AS ok FROM appeals WHERE session_id = ? AND (reviewer_id = ? OR second_reviewer_id = ?)')
    .get(sessionId, user.sub, user.sub);
  return !!r;
}
