import type { Appeal, Role } from '@fetena/shared';
import type { DB } from './db.js';
import { loadAppeal } from './repo.js';

/** Reviewers see evidence but never the candidate's name, ID or test centre. */
export const isBlind = (role: Role): boolean => role === 'reviewer' || role === 'second_reviewer';

export function appealFor(db: DB, sessionId: string): Appeal | undefined {
  const r = db.prepare('SELECT id FROM appeals WHERE session_id = ? ORDER BY created_at DESC LIMIT 1').get(sessionId) as { id: string } | undefined;
  return r ? loadAppeal(db, r.id) : undefined;
}

/** Managers and auditors may open any session. A reviewer may open only a session they are assigned to by an appeal. */
export function mayViewSession(db: DB, user: { sub: string; role: Role }, sessionId: string): boolean {
  if (!isBlind(user.role)) return true;
  const r = db
    .prepare('SELECT 1 AS ok FROM appeals WHERE session_id = ? AND (reviewer_id = ? OR second_reviewer_id = ?)')
    .get(sessionId, user.sub, user.sub);
  return !!r;
}
