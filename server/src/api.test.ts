import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { verifyAudit } from './audit.js';
import { loadConfig } from './config.js';
import { openDb, type DB } from './db.js';
import { pickSecondReviewer } from './repo.js';
import { DEMO_PASSWORD } from './seed/data.js';
import { seedDatabase } from './seed/run.js';

let app: FastifyInstance;
let db: DB;

beforeEach(async () => {
  const cfg = loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:', LOGIN_RATE_MAX: '1000', WEB_DIST: '/nonexistent' } as NodeJS.ProcessEnv);
  db = openDb(':memory:');
  seedDatabase(db);
  app = await buildApp(cfg, db);
});
afterEach(async () => {
  await app.close();
  db.close();
});

const H = { 'x-requested-with': 'fetena' };

async function login(username: string): Promise<Record<string, string>> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { username, password: DEMO_PASSWORD } });
  expect(res.statusCode).toBe(200);
  const c = res.cookies.find((x) => x.name === 'fetena_token')!;
  expect(c.httpOnly).toBe(true);
  expect(c.sameSite).toBe('Strict');
  return { ...H, cookie: `fetena_token=${c.value}` };
}

const get = (url: string, headers: Record<string, string>) => app.inject({ method: 'GET', url, headers });
const act = (id: string, headers: Record<string, string>, payload: unknown) =>
  app.inject({ method: 'POST', url: `/api/appeals/${id}/actions`, headers, payload: payload as object });

const propose = { type: 'propose', reasonCode: 'measurement', cite: 'Right camera, 4:11', text: 'The wheel looks inside the line on the right camera.' };

describe('platform basics', () => {
  it('reports health and readiness', async () => {
    expect((await get('/api/health', {})).json()).toEqual({ status: 'ok' });
    expect((await get('/api/ready', {})).json()).toEqual({ status: 'ready' });
  });
  it('requires sign-in for data', async () => {
    expect((await get('/api/sessions', {})).statusCode).toBe(401);
  });
  it('reports no user (not an error) when signed out', async () => {
    const res = await get('/api/auth/me', {});
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ user: null });
  });
  it('rejects wrong credentials without saying which part was wrong', async () => {
    const bad = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { username: 'manager', password: 'nope' } });
    const none = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { username: 'nobody', password: 'nope' } });
    expect(bad.statusCode).toBe(401);
    expect(bad.json()).toEqual(none.json());
  });
  it('ends the session on sign-out, for that sign-in only', async () => {
    const copied = await login('manager');
    const other = await login('manager');
    expect((await app.inject({ method: 'POST', url: '/api/auth/logout', headers: copied })).statusCode).toBe(200);
    expect((await get('/api/sessions', copied)).statusCode).toBe(401);
    expect((await get('/api/auth/me', copied)).json()).toEqual({ user: null });
    expect((await get('/api/sessions', other)).statusCode).toBe(200);
    expect(db.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE action = 'auth.logout'").get()).toEqual({ n: 1 });
  });
  it('refuses a sign-in token that cannot be revoked', async () => {
    const token = app.jwt.sign({ sub: 'u-manager', role: 'manager', name: 'Centre manager' } as never, { expiresIn: '1h' });
    expect((await get('/api/sessions', { cookie: `fetena_token=${token}` })).statusCode).toBe(401);
  });
  it('does not record what was typed as the username of a failed sign-in', async () => {
    const secret = 'My-Secret-Passw0rd';
    for (const username of [secret, 'manager']) await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { username, password: 'nope' } });
    const rows = db.prepare("SELECT entity FROM audit_events WHERE action = 'auth.login_failed' ORDER BY seq").all() as { entity: string }[];
    expect(rows.map((r) => r.entity)).toEqual(['user:unknown', expect.stringMatching(/^user:u-/)]);
    expect(JSON.stringify(db.prepare('SELECT * FROM audit_events').all())).not.toContain(secret);
  });
  it('blocks state-changing requests that lack the CSRF header', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'manager', password: DEMO_PASSWORD } });
    expect(res.statusCode).toBe(403);
  });
  it('validates input', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { username: '' } });
    expect(res.statusCode).toBe(422);
  });
  it('sets security headers', async () => {
    const res = await get('/api/health', {});
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('seeded data', () => {
  it('stores scores that match the mock dataset', async () => {
    const mgr = await login('manager');
    const { sessions } = (await get('/api/sessions', mgr)).json();
    const byId = Object.fromEntries(sessions.map((s: { id: string; score: number | null; state: string }) => [s.id, s]));
    expect(sessions).toHaveLength(8);
    expect(byId['S-0418']).toMatchObject({ score: 78, firstScore: 68, state: 'pass' });
    expect(byId['S-0420'].score).toBe(84);
    expect(byId['S-0419']).toMatchObject({ score: 61, state: 'fail' });
    expect(byId['S-0417'].score).toBe(91);
    expect(byId['S-0416']).toMatchObject({ score: 66, state: 'fail' });
    expect(byId['S-0414'].score).toBe(72);
    expect(byId['S-0421'].state).toBe('scoring');
    expect(byId['S-0415'].state).toBe('invalid');
  });
  it('returns replay data for a scored session and none for an invalid one', async () => {
    const mgr = await login('manager');
    const full = (await get('/api/sessions/S-0418', mgr)).json();
    expect(full.telemetry.samples).toHaveLength(1381);
    expect(full.faults).toHaveLength(6);
    expect(full.result.total).toBe(78);
    const bad = (await get('/api/sessions/S-0415', mgr)).json();
    expect(bad.telemetry).toBeNull();
    expect(bad.result).toBeNull();
  });
});

describe('access control and blind review', () => {
  it('shows the candidate to managers but hides them from reviewers', async () => {
    const mgr = await login('manager');
    const rev = await login('r05');
    const m = (await get('/api/sessions/S-0418', mgr)).json();
    const r = (await get('/api/sessions/S-0418', rev)).json();
    expect(m.session.candidateName).toBe('Hana T.');
    expect(r.session.candidateName).toBeNull();
    expect(r.session.centre).toBeNull();
    expect(r.session.candidateRef).toBeNull();
  });
  it('limits reviewers to the sessions they are assigned', async () => {
    const rev = await login('r05');
    expect((await get('/api/sessions', rev)).json().sessions).toHaveLength(1);
    expect((await get('/api/sessions/S-0420', rev)).statusCode).toBe(404);
    const f03 = await login('f03');
    expect((await get('/api/sessions/S-0418', f03)).statusCode).toBe(404);
    expect((await get('/api/appeals/A-0093', f03)).statusCode).toBe(404);
  });
  it('restricts oversight and audit by role', async () => {
    const rev = await login('r05');
    const mgr = await login('manager');
    const aud = await login('auditor');
    expect((await get('/api/oversight', rev)).statusCode).toBe(403);
    expect((await get('/api/oversight', mgr)).statusCode).toBe(200);
    expect((await get('/api/audit', mgr)).statusCode).toBe(403);
    expect((await get('/api/audit', aud)).statusCode).toBe(200);
  });
  it('does not let a manager act on an appeal', async () => {
    const mgr = await login('manager');
    const res = await act('A-0093', mgr, { type: 'uphold' });
    expect(res.statusCode).toBe(403);
  });
});

describe('appeal workflow', () => {
  it('a proposed override does not change the score and gets an AI objection', async () => {
    const rev = await login('r05');
    const res = await act('A-0093', rev, propose);
    expect(res.statusCode).toBe(200);
    const a = (await get('/api/appeals/A-0093', rev)).json();
    expect(a.appeal.stage).toBe('challenged');
    expect(a.appeal.override.objection).toMatch(/agree within 2 cm/);
    expect(a.allowedActions).toEqual(['withdraw', 'escalate']);
    const mgr = await login('manager');
    expect((await get('/api/sessions/S-0418', mgr)).json().result.total).toBe(78);
  });
  it('rejects a short argument', async () => {
    const rev = await login('r05');
    const res = await act('A-0093', rev, { ...propose, text: 'no' });
    expect(res.statusCode).toBe(422);
  });
  it('draws the second reviewer at random from everyone eligible, never the first', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(pickSecondReviewer(db, 'u-r05')!.id);
    expect([...seen].sort()).toEqual(['u-f02', 'u-f03']);
    for (let i = 0; i < 50; i++) expect(pickSecondReviewer(db, 'u-f02')).toEqual({ id: 'u-f03', of: 1 });
  });

  /** Who was drawn, the other one, and the audit entry that recorded the draw. */
  async function drawn() {
    const row = db.prepare("SELECT second_reviewer_id AS id FROM appeals WHERE id = 'A-0093'").get() as { id: string };
    const [mine, other] = row.id === 'u-f02' ? ['f02', 'f03'] : ['f03', 'f02'];
    return { id: row.id, second: await login(mine!), other: await login(other!) };
  }

  it('removes the fault only after escalation and approval by the assigned second reviewer', async () => {
    const rev = await login('r05');
    expect((await act('A-0093', rev, propose)).statusCode).toBe(200);
    // The first reviewer cannot approve alone.
    expect((await act('A-0093', rev, { type: 'second_decide', decision: 'approve' })).statusCode).toBe(403);
    expect((await act('A-0093', rev, { type: 'escalate' })).statusCode).toBe(200);
    const { id, second, other } = await drawn();
    const entry = db.prepare("SELECT detail FROM audit_events WHERE action = 'appeal.escalate'").get() as { detail: string };
    expect(JSON.parse(entry.detail)).toMatchObject({ secondReviewerId: id, candidates: 2 });
    // A second reviewer who was not assigned cannot decide it.
    expect((await act('A-0093', other, { type: 'second_decide', decision: 'approve' })).statusCode).toBe(404);
    const ok = await act('A-0093', second, { type: 'second_decide', decision: 'approve' });
    expect(ok.statusCode).toBe(200);
    const mgr = await login('manager');
    const s = (await get('/api/sessions/S-0418', mgr)).json();
    expect(s.result.total).toBe(88);
    expect(s.faults.find((f: { id: number }) => f.id === 4).status).toBe('overturned_override');
    expect(s.session.appealStage).toBe('approved');
  });
  it('keeps the fault when the second reviewer rejects', async () => {
    const rev = await login('r05');
    await act('A-0093', rev, propose);
    await act('A-0093', rev, { type: 'escalate' });
    const { second } = await drawn();
    expect((await act('A-0093', second, { type: 'second_decide', decision: 'reject' })).statusCode).toBe(200);
    const mgr = await login('manager');
    expect((await get('/api/sessions/S-0418', mgr)).json().result.total).toBe(78);
  });
  it('refuses actions that are not valid at the current stage', async () => {
    const rev = await login('r05');
    const res = await act('A-0093', rev, { type: 'escalate' });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('bad_stage');
  });
});

describe('audit log', () => {
  it('records actions in a verifiable hash chain', async () => {
    const rev = await login('r05');
    await act('A-0093', rev, propose);
    await act('A-0093', rev, { type: 'withdraw' });
    const aud = await login('auditor');
    const events = (await get('/api/audit?limit=50', aud)).json().events as { action: string; actor_role: string | null }[];
    const actions = events.map((e) => e.action);
    expect(actions).toContain('appeal.propose');
    expect(actions).toContain('appeal.withdraw');
    expect(actions).toContain('system.seed');
    const v = (await get('/api/audit/verify', aud)).json();
    expect(v.ok).toBe(true);
    expect(v.count).toBe(5); // seed, 2 logins, propose, withdraw
  });
  it('logs refused actions too', async () => {
    const mgr = await login('manager');
    await act('A-0093', mgr, { type: 'uphold' });
    const aud = await login('auditor');
    const events = (await get('/api/audit', aud)).json().events as { action: string }[];
    expect(events.some((e) => e.action === 'appeal.rejected_action')).toBe(true);
  });
  it('is append-only in the database', () => {
    expect(() => db.prepare("UPDATE audit_events SET action = 'x' WHERE seq = 1").run()).toThrow(/append-only/);
    expect(() => db.prepare('DELETE FROM audit_events WHERE seq = 1').run()).toThrow(/append-only/);
  });
  it('detects tampering by someone with direct database access', () => {
    expect(verifyAudit(db).ok).toBe(true);
    db.exec('DROP TRIGGER audit_no_update');
    db.prepare("UPDATE audit_events SET detail = '{\"dataset\":\"edited\"}' WHERE seq = 1").run();
    const v = verifyAudit(db);
    expect(v.ok).toBe(false);
    expect(v.brokenAtSeq).toBe(1);
    expect(v.reason).toMatch(/changed/);
  });
  it('detects a deleted event', async () => {
    const rev = await login('r05');
    await act('A-0093', rev, propose);
    await act('A-0093', rev, { type: 'withdraw' });
    db.exec('DROP TRIGGER audit_no_delete');
    const mid = (db.prepare("SELECT seq FROM audit_events WHERE action = 'appeal.propose'").get() as { seq: number }).seq;
    db.prepare('DELETE FROM audit_events WHERE seq = ?').run(mid);
    const v = verifyAudit(db);
    expect(v.ok).toBe(false);
    expect(v.reason).toMatch(/missing/);
  });
});

describe('configuration', () => {
  it('refuses to start in production without a JWT secret', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toThrow(/JWT_SECRET/);
  });
  it('defaults trust-proxy to a real boolean false', () => {
    expect(loadConfig({ NODE_ENV: 'test' } as NodeJS.ProcessEnv).TRUST_PROXY).toBe(false);
  });
  it('turns demo features off by default in production', () => {
    const c = loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40) } as NodeJS.ProcessEnv);
    expect(c.DEMO_MODE).toBe(false);
    expect(c.SEED_ON_START).toBe(false);
    expect(c.COOKIE_SECURE).toBe(true);
  });
});
