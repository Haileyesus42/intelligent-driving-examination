import { randomInt } from 'node:crypto';
import {
  scoreSession,
  type Appeal,
  type AppealAction,
  type AppealOverride,
  type AppealStage,
  type Fault,
  type FaultStatus,
  type ResultState,
  type RuleSet,
  type ScoreResult,
  type Severity,
} from '@fetena/shared';
import type { DB } from './db.js';

interface SessionRow {
  id: string;
  started_at: string;
  candidate_name: string;
  candidate_ref: string;
  category: string;
  kit: string;
  centre: string;
  state: ResultState;
  state_note: string | null;
  first_score: number | null;
  score: number | null;
  rule_set_id: string;
  rule_set_version: string;
  track_id: string | null;
  observations: string | null;
  telemetry: string | null;
}

interface FaultRow {
  session_id: string;
  id: number;
  rule_id: string;
  domain: string;
  severity: Severity;
  points: number;
  time_sec: number;
  title: string;
  measurement: string;
  limit_text: string;
  source: string;
  confidence: number;
  tip: string;
  status: FaultStatus;
  status_note: string | null;
  tolerance_cm: number | null;
  measurements: string;
}

interface AppealRow {
  id: string;
  session_id: string;
  fault_id: number;
  stage: AppealStage;
  reviewer_id: string;
  second_reviewer_id: string | null;
  override: string | null;
  candidate_statements: string;
  reanalysis: string;
  created_at: string;
  updated_at: string;
}

export interface SessionSummary {
  id: string;
  startedAt: string;
  candidateName: string | null;
  candidateRef: string | null;
  category: string;
  kit: string;
  centre: string | null;
  state: ResultState;
  stateNote: string | null;
  score: number | null;
  firstScore: number | null;
  appealId: string | null;
  appealStage: AppealStage | null;
}

export const getSessionRow = (db: DB, id: string): SessionRow | undefined =>
  db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SessionRow | undefined;

export function toSummary(db: DB, r: SessionRow, blind: boolean): SessionSummary {
  const a = db.prepare('SELECT id, stage FROM appeals WHERE session_id = ? ORDER BY created_at DESC LIMIT 1').get(r.id) as
    | { id: string; stage: AppealStage }
    | undefined;
  return {
    id: r.id,
    startedAt: r.started_at,
    candidateName: blind ? null : r.candidate_name,
    candidateRef: blind ? null : r.candidate_ref,
    category: r.category,
    kit: r.kit,
    centre: blind ? null : r.centre,
    state: r.state,
    stateNote: r.state_note,
    score: r.score,
    firstScore: r.first_score,
    appealId: a?.id ?? null,
    appealStage: a?.stage ?? null,
  };
}

export const listSessionRows = (db: DB): SessionRow[] =>
  db.prepare('SELECT * FROM sessions ORDER BY started_at DESC').all() as SessionRow[];

export const listSessionRowsForReviewer = (db: DB, userId: string): SessionRow[] =>
  db
    .prepare(
      `SELECT DISTINCT s.* FROM sessions s JOIN appeals a ON a.session_id = s.id
       WHERE a.reviewer_id = ? OR a.second_reviewer_id = ? ORDER BY s.started_at DESC`,
    )
    .all(userId, userId) as SessionRow[];

export function getRuleSet(db: DB, id: string, version: string): RuleSet {
  const r = db.prepare('SELECT body FROM rule_sets WHERE id = ? AND version = ?').get(id, version) as { body: string } | undefined;
  if (!r) throw new Error(`rule set ${id}@${version} not found`);
  return JSON.parse(r.body) as RuleSet;
}

const toFault = (r: FaultRow): Fault => ({
  id: r.id,
  ruleId: r.rule_id,
  domain: r.domain,
  severity: r.severity,
  points: r.points,
  timeSec: r.time_sec,
  title: r.title,
  measurement: r.measurement,
  limit: r.limit_text,
  source: r.source,
  confidence: r.confidence,
  tip: r.tip,
  status: r.status,
  ...(r.status_note ? { statusNote: r.status_note } : {}),
  ...(r.tolerance_cm !== null ? { toleranceCm: r.tolerance_cm } : {}),
  measurements: JSON.parse(r.measurements),
});

export const loadFaults = (db: DB, sessionId: string): Fault[] =>
  (db.prepare('SELECT * FROM faults WHERE session_id = ? ORDER BY id').all(sessionId) as FaultRow[]).map(toFault);

export const loadFault = (db: DB, sessionId: string, id: number): Fault | undefined => {
  const r = db.prepare('SELECT * FROM faults WHERE session_id = ? AND id = ?').get(sessionId, id) as FaultRow | undefined;
  return r ? toFault(r) : undefined;
};

export function loadDetailBlobs(row: SessionRow): { observations: unknown; telemetry: unknown } {
  return {
    observations: row.observations ? JSON.parse(row.observations) : null,
    telemetry: row.telemetry ? JSON.parse(row.telemetry) : null,
  };
}

export function scoreFor(db: DB, row: SessionRow): ScoreResult | null {
  if (row.state === 'scoring' || row.state === 'invalid') return null;
  return scoreSession(getRuleSet(db, row.rule_set_id, row.rule_set_version), loadFaults(db, row.id));
}

/** Re-scores a session from its stored faults and saves the result. Call after any fault changes. */
export function rescore(db: DB, sessionId: string): ScoreResult | null {
  const row = getSessionRow(db, sessionId);
  if (!row) throw new Error(`session ${sessionId} not found`);
  const result = scoreFor(db, row);
  if (result) db.prepare('UPDATE sessions SET score = ?, state = ? WHERE id = ?').run(result.total, result.passed ? 'pass' : 'fail', sessionId);
  return result;
}

const toAppeal = (r: AppealRow): Appeal => ({
  id: r.id,
  sessionId: r.session_id,
  stage: r.stage,
  faultId: r.fault_id,
  reviewerId: r.reviewer_id,
  secondReviewerId: r.second_reviewer_id,
  override: r.override ? (JSON.parse(r.override) as AppealOverride) : null,
});

export const getAppealRow = (db: DB, id: string): AppealRow | undefined =>
  db.prepare('SELECT * FROM appeals WHERE id = ?').get(id) as AppealRow | undefined;

export const loadAppeal = (db: DB, id: string): Appeal | undefined => {
  const r = getAppealRow(db, id);
  return r ? toAppeal(r) : undefined;
};

export function appealExtras(db: DB, id: string) {
  const r = getAppealRow(db, id)!;
  const events = db.prepare('SELECT at, text FROM appeal_events WHERE appeal_id = ? ORDER BY id').all(id) as { at: string; text: string }[];
  return {
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    candidateStatements: JSON.parse(r.candidate_statements) as { faultId: number; text: string }[],
    reanalysis: JSON.parse(r.reanalysis) as { faultId: number; outcome: 'overturned' | 'upheld'; text: string }[],
    events,
  };
}

export function listAppealsFor(db: DB, user: { sub: string; role: string }): Appeal[] {
  const rows =
    user.role === 'reviewer' || user.role === 'second_reviewer'
      ? (db.prepare('SELECT * FROM appeals WHERE reviewer_id = ? OR second_reviewer_id = ? ORDER BY created_at DESC').all(user.sub, user.sub) as AppealRow[])
      : (db.prepare('SELECT * FROM appeals ORDER BY created_at DESC').all() as AppealRow[]);
  return rows.map(toAppeal);
}

export function saveAppeal(db: DB, a: Appeal): void {
  db.prepare('UPDATE appeals SET stage = ?, second_reviewer_id = ?, override = ?, updated_at = ? WHERE id = ?').run(
    a.stage,
    a.secondReviewerId,
    a.override ? JSON.stringify(a.override) : null,
    new Date().toISOString(),
    a.id,
  );
}

export function addAppealEvent(db: DB, appealId: string, text: string): void {
  db.prepare('INSERT INTO appeal_events (appeal_id, at, text) VALUES (?, ?, ?)').run(appealId, new Date().toISOString(), text);
}

export function overturnFault(db: DB, sessionId: string, faultId: number, note: string): void {
  db.prepare("UPDATE faults SET status = 'overturned_override', status_note = ? WHERE session_id = ? AND id = ?").run(note, sessionId, faultId);
}

/** A second reviewer drawn at random from everyone eligible, with the size of the draw for the audit log. */
export function pickSecondReviewer(db: DB, firstReviewerId: string): { id: string; of: number } | null {
  const all = db.prepare("SELECT id FROM users WHERE role = 'second_reviewer' AND id != ? ORDER BY id").all(firstReviewerId) as { id: string }[];
  return all.length ? { id: all[randomInt(all.length)]!.id, of: all.length } : null;
}

export function allowedActions(a: Appeal, user: { sub: string; role: string }): AppealAction['type'][] | ('approve' | 'reject')[] {
  if (user.role === 'reviewer' && user.sub === a.reviewerId) {
    if (a.stage === 'review') return ['uphold', 'propose'];
    if (a.stage === 'challenged') return ['withdraw', 'escalate'];
  }
  if (user.role === 'second_reviewer' && user.sub === a.secondReviewerId && a.stage === 'escalated') return ['approve', 'reject'];
  return [];
}
