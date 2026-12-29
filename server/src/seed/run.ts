import { scoreSession, type Fault } from '@fetena/shared';
import { fileURLToPath } from 'node:url';
import { appendAudit } from '../audit.js';
import { loadConfig } from '../config.js';
import { openDb, type DB } from '../db.js';
import { hashPassword } from '../password.js';
import { APPEAL, DEMO_PASSWORD, GAZE, IDENTITY, OVERSIGHT, PHASES, POSITIVES, REANALYSIS_NOTE, RULE_SET, SESSIONS, T, USERS, RULE_ITEMS } from './data.js';
import { buildTelemetry, buildTrack } from './track.js';

const ADDIS_UTC_OFFSET_H = 3;

/** An ISO timestamp for a local (Addis Ababa) wall-clock time today. */
function today(h: number, m: number): string {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h - ADDIS_UTC_OFFSET_H, m)).toISOString();
}

const ago = (min: number): string => new Date(Date.now() - min * 60_000).toISOString();

export function isSeeded(db: DB): boolean {
  return (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c > 0;
}

/** Loads the mock dataset. Safe to call once on an empty database. */
export function seedDatabase(db: DB): void {
  const telemetry = JSON.stringify(buildTelemetry());
  const track = buildTrack();

  db.transaction(() => {
    const now = new Date().toISOString();
    const insUser = db.prepare('INSERT INTO users (id, username, display_name, role, password_hash, created_at) VALUES (?,?,?,?,?,?)');
    for (const u of USERS) insUser.run(u.id, u.username, u.name, u.role, hashPassword(DEMO_PASSWORD), now);

    db.prepare('INSERT INTO rule_sets (id, version, body) VALUES (?,?,?)').run(RULE_SET.id, RULE_SET.version, JSON.stringify({ ...RULE_SET, items: RULE_ITEMS }));
    db.prepare('INSERT INTO tracks (id, body) VALUES (?,?)').run(track.id, JSON.stringify(track));
    db.prepare('INSERT INTO oversight_snapshots (id, body) VALUES (?,?)').run('pilot-1', JSON.stringify(OVERSIGHT));

    const insSession = db.prepare(
      `INSERT INTO sessions (id, started_at, candidate_name, candidate_ref, category, kit, centre, state, state_note, first_score, score,
        rule_set_id, rule_set_version, track_id, observations, telemetry) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    const insFault = db.prepare(
      `INSERT INTO faults (session_id, id, rule_id, domain, severity, points, time_sec, title, measurement, limit_text, source, confidence, tip,
        status, status_note, tolerance_cm, measurements) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    );

    for (const s of SESSIONS) {
      const full = s.state === 'pass' || s.state === 'fail';
      const sorted = s.faults.map((k) => T[k]!).sort((a, b) => a.timeSec - b.timeSec);
      const faults: Fault[] = sorted.map((t, i) => ({
        ...t,
        id: i + 1,
        status: s.id === 'S-0418' && t.ruleId === 'MOVE_OFF_MIRROR' ? 'overturned_auto' : 'confirmed',
        ...(s.id === 'S-0418' && t.ruleId === 'MOVE_OFF_MIRROR' ? { statusNote: REANALYSIS_NOTE } : {}),
      }));
      const score = full ? scoreSession(RULE_SET, faults).total : null;
      const hasMirrorFault = s.faults.includes('MIRROR');
      const observations = full
        ? {
            consent: { check: 'simulated', method: 'simulated' },
            phases: PHASES,
            gaze: [...GAZE, ...(hasMirrorFault && s.id !== 'S-0418' ? [] : [[300.6, 'R', s.id === 'S-0418' ? 1 : 0]])].sort((a, b) => (a[0] as number) - (b[0] as number)),
            identity: IDENTITY,
            positives: POSITIVES,
            integrity: { segmentsVerified: 522, segmentsTotal: 522, signaturesValid: 3, signaturesTotal: 3, clockOffsetMs: 4, tamperEvents: 0, rtkFixedPct: 99.6, calibration: 'Passed, 07:42' },
          }
        : null;
      const [h, m] = s.at;
      insSession.run(
        s.id, today(h, m), s.name, s.ref, s.category, s.kit, 'Pilot yard 1', s.state, s.note ?? null,
        full ? (s.firstScore ?? score) : null, score, RULE_SET.id, RULE_SET.version, full ? track.id : null,
        observations ? JSON.stringify(observations) : null, full ? telemetry : null,
      );
      for (const f of faults) {
        insFault.run(
          s.id, f.id, f.ruleId, f.domain, f.severity, f.points, f.timeSec, f.title, f.measurement, f.limit, f.source, f.confidence, f.tip,
          f.status, f.statusNote ?? null, f.toleranceCm ?? null, JSON.stringify(f.measurements),
        );
      }
    }

    db.prepare(
      `INSERT INTO appeals (id, session_id, fault_id, stage, reviewer_id, second_reviewer_id, override, candidate_statements, reanalysis, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(APPEAL.id, APPEAL.sessionId, APPEAL.faultId, 'review', APPEAL.reviewerId, null, null, JSON.stringify(APPEAL.statements), JSON.stringify(APPEAL.reanalysis), ago(60), ago(52));
    const insEvent = db.prepare('INSERT INTO appeal_events (appeal_id, at, text) VALUES (?,?,?)');
    // Offsets in minutes before seeding, so the history is always in the past and in order.
    const offsets = [60, 59, 53, 53, 52];
    APPEAL.events.forEach(([, text], i) => insEvent.run(APPEAL.id, ago(offsets[i] ?? 52), text));

    appendAudit(db, { actorId: null, actorRole: 'system', action: 'system.seed', entity: 'database', detail: { dataset: 'mock', sessions: SESSIONS.length } });
  })();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cfg = loadConfig();
  const db = openDb(cfg.DATABASE_PATH);
  if (isSeeded(db)) {
    console.log('Database already has data; nothing to do. Delete the database file to reseed.');
  } else {
    seedDatabase(db);
    console.log(`Seeded mock data into ${cfg.DATABASE_PATH}. Demo password for every account: ${DEMO_PASSWORD}`);
  }
}
