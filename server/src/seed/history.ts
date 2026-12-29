/** Mock earlier days of work, so lists, appeals, devices, requests, assessments and the audit log have content. */
import { scoreSession, type Fault } from '@fetena/shared';
import { generateKeyPairSync } from 'node:crypto';
import { appendAudit } from '../audit.js';
import type { DB } from '../db.js';
import { RULE_SET, T, type SessionSeed } from './data.js';
import { rng } from './drive.js';

const NAMES = ['Kalkidan A.', 'Bereket T.', 'Mahlet G.', 'Henok W.', 'Saron D.', 'Natnael F.', 'Eden H.', 'Yared M.', 'Lidya S.', 'Amanuel K.', 'Rahel B.', 'Ermias N.', 'Tsion Y.', 'Fitsum L.', 'Hiwot Z.', 'Robel G.', 'Mekdes T.', 'Surafel D.'];
const KITS = ['K-02', 'K-03', 'K-04', 'K-07'];
/** How often each fault turns up, roughly in line with the mock oversight figures. */
const RATE: [keyof typeof T, number][] = [['MIRROR', 0.3], ['ROLLBACK', 0.3], ['SCURVE', 0.22], ['BAY', 0.2], ['KERB', 0.18], ['SPEED', 0.14], ['STALL', 0.12], ['LATE', 0.1], ['HARSH', 0.08]];

export function historySessions(): { seed: SessionSeed; daysAgo: number }[] {
  return NAMES.map((name, i) => {
    const id = `S-${String(396 + i).padStart(4, '0')}`;
    const r = rng(`${id}:history`);
    const weak = i % 3 === 1;
    const faults = RATE.filter(([, p]) => r(0, 1) < p * (weak ? 4.5 : 1)).map(([k]) => k);
    const passed = scoreSession(RULE_SET, faults.map((k, n) => ({ ...T[k]!, id: n + 1, status: 'confirmed' }) as Fault)).passed;
    const slot = i % 6;
    return {
      daysAgo: 3 - Math.floor(i / 6),
      seed: { id, at: [8 + Math.floor(slot / 2), (slot % 2) * 30 + 5], name, ref: `Fayda ••••${String(Math.floor(r(1000, 9999)))}`, category: 'Private car', kit: KITS[i % KITS.length]!, state: passed ? 'pass' : 'fail', faults },
    };
  });
}

export function seedHistory(db: DB, insert: (s: SessionSeed, daysAgo: number) => void): void {
  const sessions = historySessions();
  for (const { seed, daysAgo } of sessions) insert(seed, daysAgo);

  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const audit = (actorId: string, actorRole: string, action: string, entity: string, detail: Record<string, unknown> = {}) =>
    appendAudit(db, { actorId, actorRole, action, entity, detail: { ...detail, dataset: 'mock' } });

  // Kits. The private keys are discarded, so these cannot upload anything.
  for (const kit of KITS) {
    const id = `dev-mock-${kit.toLowerCase()}`;
    const publicKey = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }) as string;
    db.prepare("INSERT INTO devices (id, kit, public_key, status, created_at, created_by) VALUES (?,?,?,'active',?, 'u-mgr')").run(id, kit, publicKey, ago(24 * 30));
    audit('u-mgr', 'manager', 'device.register', `device:${id}`, { kit });
    db.prepare('UPDATE sessions SET device_id = ? WHERE kit = ?').run(id, kit);
    db.prepare('UPDATE devices SET last_seen_at = (SELECT MAX(started_at) FROM sessions WHERE device_id = ?) WHERE id = ?').run(id, id);
  }

  // Appeals already decided: the reviewer upheld the fault.
  const faultOf = db.prepare("SELECT id, title FROM faults WHERE session_id = ? AND status = 'confirmed' ORDER BY points DESC, id LIMIT 1");
  const appealable = sessions.filter(({ seed }) => seed.faults.length > 0).slice(0, 2);
  appealable.forEach(({ seed, daysAgo }, i) => {
    const fault = faultOf.get(seed.id) as { id: number; title: string };
    const id = `A-00${80 + i}`;
    const at = ago(24 * daysAgo - 3);
    db.prepare(
      `INSERT INTO appeals (id, session_id, fault_id, stage, reviewer_id, second_reviewer_id, override, candidate_statements, reanalysis, created_at, updated_at)
       VALUES (?,?,?,'upheld','u-r05',NULL,NULL,?,?,?,?)`,
    ).run(id, seed.id, fault.id,
      JSON.stringify([{ faultId: fault.id, text: 'I do not agree with this fault. Please check the recording.' }]),
      JSON.stringify([{ faultId: fault.id, outcome: 'upheld', text: 'All streams re-checked; the reading stands. Sent to blind review.' }]), at, at);
    const event = db.prepare('INSERT INTO appeal_events (appeal_id, at, text) VALUES (?,?,?)');
    event.run(id, at, `Candidate appealed: ${fault.title}`);
    event.run(id, at, 'Blind reviewer upheld the fault');
    audit('u-r05', 'reviewer', 'appeal.decide', `appeal:${id}`, { outcome: 'upheld' });
  });

  const request = db.prepare('INSERT INTO candidate_requests (session_id, kind, note, created_at) VALUES (?,?,?,?)');
  request.run(sessions[14]!.seed.id, 'correct_details', 'My middle initial is spelled wrong on the report.', ago(20));
  request.run(sessions[9]!.seed.id, 'delete_data', 'Please delete my recordings now that I have my result.', ago(44));

  // Independent assessments: one session scored by both assessors, one still waiting.
  const assess = (aid: string, sessionId: string, assessor: string, drop: number, submit: boolean) => {
    db.prepare("INSERT INTO assessments (id, session_id, assessor_id, status, assigned_by, assigned_at) VALUES (?,?,?,'draft','u-mgr',?)").run(aid, sessionId, assessor, ago(30));
    audit('u-mgr', 'manager', 'assessment.assign', `assessment:${aid}`, { sessionId, assessorId: assessor });
    if (!submit) return;
    // Each assessor misses a different fault, so there is something to compare.
    const faults = db.prepare('SELECT rule_id, time_sec, points, domain, severity FROM faults WHERE session_id = ? ORDER BY id').all(sessionId) as { rule_id: string; time_sec: number; points: number; domain: string; severity: string }[];
    const kept = faults.filter((_, n) => n !== drop);
    const entry = db.prepare('INSERT INTO assessment_entries (assessment_id, n, rule_id, time_sec, note, points, domain, severity) VALUES (?,?,?,?,?,?,?,?)');
    kept.forEach((f, n) => entry.run(aid, n, f.rule_id, f.time_sec, '', f.points, f.domain, f.severity));
    const result = scoreSession(RULE_SET, kept.map((f, n) => ({ ...f, id: n + 1, status: 'confirmed' }) as unknown as Fault));
    db.prepare("UPDATE assessments SET status = 'submitted', submitted_at = ?, total = ?, passed = ? WHERE id = ?").run(ago(26), result.total, result.passed ? 1 : 0, aid);
    audit(assessor, 'assessor', 'assessment.submit', `assessment:${aid}`, { total: result.total, passed: result.passed });
  };
  const [first, second] = sessions.filter(({ seed }) => seed.faults.length >= 2).slice(-2).map((x) => x.seed.id);
  assess('as-000000000a01', first!, 'u-s01', 0, true);
  assess('as-000000000a02', first!, 'u-s02', 1, true);
  assess('as-000000000a03', second!, 'u-s01', 0, false);
}
