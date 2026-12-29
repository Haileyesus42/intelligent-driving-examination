import Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { verifyAudit } from './audit.js';
import { loadConfig } from './config.js';
import { migrate, openDb, type DB } from './db.js';
import { migrations } from './migrations.js';
import { DEMO_PASSWORD, RULE_ITEMS } from './seed/data.js';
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
type Headers = Record<string, string>;
async function login(username: string): Promise<Headers> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { username, password: DEMO_PASSWORD } });
  return { ...H, cookie: `fetena_token=${res.cookies.find((x) => x.name === 'fetena_token')!.value}` };
}
const call = (method: 'GET' | 'POST' | 'PUT', url: string, headers: Headers, payload?: object) => app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
const assign = async (mgr: Headers, ids = ['u-s01', 'u-s02'], session = 'S-0418') =>
  (await call('POST', `/api/sessions/${session}/assessments`, mgr, { assessorIds: ids })).json().assessments as { id: string }[];
const entry = (ruleId: string, timeSec = 41) => ({ ruleId, timeSec, note: '' });

describe('who can reach what', () => {
  it('gives an assessor nothing on any other staff route', async () => {
    const h = await login('assessor1');
    // Public, own-session, or meant for assessors. A new route must be listed here or refuse them.
    const open = ['/api/health', '/api/ready', '/api/config', '/api/rulepack/public-key', '/api/auth/login', '/api/auth/logout', '/api/auth/me', '/api/candidate/logout', '/api/tracks/:id', '/api/assessments', '/api/assessments/:id', '/api/assessments/:id/draft', '/api/assessments/:id/submit', '/api/sessions/:id/comparison'];
    const others = app.routeList.filter((r) => r.url.startsWith('/api/') && !open.includes(r.url) && r.method !== 'HEAD' && r.method !== 'OPTIONS');
    expect(others.length).toBeGreaterThan(15);
    for (const r of others) {
      const url = r.url.replace(':clientRef', 'x').replace(':n', '0').replace(':id', r.url.includes('appeals') ? 'A-0093' : r.url.includes('devices') ? 'dev-00000000' : r.url.includes('assessments') && !r.url.includes('sessions') ? 'as-000000000000' : 'S-0418');
      const res = await app.inject({ method: r.method as 'GET', url, headers: h, ...(r.method === 'GET' ? {} : { payload: {} }) });
      expect([400, 401, 403, 404, 415, 422], `${r.method} ${r.url} -> ${res.statusCode}`).toContain(res.statusCode);
      if (!r.url.startsWith('/api/ingest') && !r.url.startsWith('/api/candidate/')) expect([401, 403], `${r.method} ${r.url}`).toContain(res.statusCode);
    }
  });
});

describe('independent scoring', () => {
  it('lets only a manager assign, and only assessors to finished sessions', async () => {
    const mgr = await login('manager');
    for (const u of ['auditor', 'r05', 'assessor1']) expect((await call('POST', '/api/sessions/S-0418/assessments', await login(u), { assessorIds: ['u-s01'] })).statusCode).toBe(403);
    const post = async (session: string, ids: string[]) => (await call('POST', `/api/sessions/${session}/assessments`, mgr, { assessorIds: ids })).json().error?.code;
    expect(await post('S-0421', ['u-s01'])).toBe('session_not_scorable');
    expect(await post('S-0418', ['u-r05'])).toBe('not_an_assessor');
    expect(await post('S-0418', ['u-s01'])).toBeUndefined();
    expect(await post('S-0418', ['u-s01'])).toBe('already_assigned');
  });

  it('shows the assessor the drive but not the candidate or the system result', async () => {
    const [a] = await assign(await login('manager'), ['u-s01']);
    const res = await call('GET', `/api/assessments/${a!.id}`, await login('assessor1'));
    expect(res.statusCode).toBe(200);
    expect(Object.keys(res.json()).sort()).toEqual(['category', 'draft', 'id', 'integrity', 'phases', 'revision', 'rules', 'sessionId', 'status', 'telemetry', 'trackId']);
    expect(Object.keys(res.json().integrity).sort()).toEqual(['rtkFixedPct', 'segmentsTotal', 'segmentsVerified', 'tamperEvents']);
    expect(res.body).not.toMatch(/Hana|Fayda|Pilot yard|candidate|"score"|"faults"|gaze|measurement|consent/i);
  });

  it('keeps each assessment private to its author', async () => {
    const [a] = await assign(await login('manager'));
    const other = await login('assessor2');
    expect((await call('GET', `/api/assessments/${a!.id}`, other)).statusCode).toBe(404);
    expect((await call('PUT', `/api/assessments/${a!.id}/draft`, other, { revision: 0, entries: [] })).statusCode).toBe(404);
    expect((await call('POST', `/api/assessments/${a!.id}/submit`, other, { revision: 0 })).statusCode).toBe(404);
    expect((await call('GET', '/api/assessments', other)).json().assessments).toHaveLength(1);
  });

  it('validates drafts, takes points from the rules, and locks on submit', async () => {
    const [a] = await assign(await login('manager'), ['u-s01']);
    const h = await login('assessor1');
    const url = `/api/assessments/${a!.id}`;
    const put = (revision: number, entries: object[]) => call('PUT', `${url}/draft`, h, { revision, entries });
    expect((await put(0, [entry('NO_SUCH_RULE')])).json().error.code).toBe('unknown_rule');
    expect((await put(0, [entry('STALL', 9999)])).json().error.code).toBe('time_out_of_range');
    expect((await put(0, [{ ...entry('SLOPE_ROLLBACK'), points: 99 }])).json()).toEqual({ revision: 1 });
    expect((await put(0, [])).json().error.code).toBe('stale_revision');
    expect((await call('POST', `${url}/submit`, h, { revision: 1 })).json()).toEqual({ status: 'submitted', total: 97, passed: true });
    expect((await put(1, [])).json().error.code).toBe('locked');
    expect(() => db.prepare("UPDATE assessments SET total = 100 WHERE id = ?").run(a!.id)).toThrow(/locked/);
    expect(() => db.prepare('DELETE FROM assessment_entries WHERE assessment_id = ?').run(a!.id)).toThrow(/locked/);
    expect(() => db.prepare("INSERT INTO assessment_entries (assessment_id, n, rule_id, time_sec, note) VALUES (?, 9, 'STALL', 1, '')").run(a!.id)).toThrow(/locked/);
  });

  it('withholds the comparison until you submit, and never shows drafts in it', async () => {
    const mgr = await login('manager');
    const [a, b] = await assign(mgr);
    const one = await login('assessor1'), two = await login('assessor2');
    const cmp = '/api/sessions/S-0418/comparison';
    expect((await call('GET', cmp, one)).json().error.code).toBe('submit_first');
    await call('PUT', `/api/assessments/${b!.id}/draft`, two, { revision: 0, entries: [entry('STALL', 118)] });
    await call('POST', `/api/assessments/${a!.id}/submit`, one, { revision: 0 });
    const mine = (await call('GET', cmp, one)).json();
    expect(mine.assessors.map((x: { total: number | null }) => x.total)).toEqual([100, null]);
    expect(mine.assessors[0].name).toBeUndefined();
    expect(mine.items.some((i: { ruleId: string }) => i.ruleId === 'STALL')).toBe(false);
    const rollback = mine.items.find((i: { ruleId: string }) => i.ruleId === 'SLOPE_ROLLBACK');
    expect(rollback).toMatchObject({ system: { points: 3 }, assessors: [{ points: 0, times: [] }, null], differs: true });
    expect((await call('GET', cmp, two)).statusCode).toBe(403);
    expect((await call('GET', cmp, mgr)).json().assessors[0].name).toBe('Assessor S-01');
    expect((await call('GET', cmp, await login('r05'))).statusCode).toBe(403);
    expect((await call('GET', '/api/sessions/S-0419/comparison', one)).statusCode).toBe(404);
  });

  it('lets a manager withdraw only unsubmitted work', async () => {
    const mgr = await login('manager');
    const [a, b] = await assign(mgr);
    await call('POST', `/api/assessments/${a!.id}/submit`, await login('assessor1'), { revision: 0 });
    const reason = { reason: 'Assessor is away this week' };
    expect((await call('POST', `/api/assessments/${a!.id}/void`, mgr, reason)).json().error.code).toBe('locked');
    expect((await call('POST', `/api/assessments/${b!.id}/void`, mgr, reason)).json()).toEqual({ status: 'voided' });
    expect((await call('GET', `/api/assessments/${b!.id}`, await login('assessor2'))).statusCode).toBe(404);
    expect(await assign(mgr, ['u-s02'])).toHaveLength(1);
  });

  it('changes nothing official, and records each step in an intact audit chain', async () => {
    const mgr = await login('manager');
    const official = () => JSON.stringify([db.prepare('SELECT * FROM sessions').all(), db.prepare('SELECT * FROM faults').all(), db.prepare('SELECT * FROM appeals').all()]);
    const before = official();
    const [a] = await assign(mgr, ['u-s01']);
    const h = await login('assessor1');
    await call('GET', `/api/assessments/${a!.id}`, h);
    await call('PUT', `/api/assessments/${a!.id}/draft`, h, { revision: 0, entries: [entry('STALL', 118)] });
    await call('POST', `/api/assessments/${a!.id}/submit`, h, { revision: 1 });
    await call('GET', '/api/sessions/S-0418/comparison', mgr);
    expect(official()).toBe(before);
    const actions = (db.prepare("SELECT action FROM audit_events WHERE action LIKE 'assessment.%' OR action = 'comparison.view' ORDER BY seq").all() as { action: string }[]).map((r) => r.action);
    expect(actions).toEqual(['assessment.assign', 'assessment.view', 'assessment.submit', 'comparison.view']);
    expect(verifyAudit(db).ok).toBe(true);
  });
});

describe('migration 5', () => {
  it('keeps the data of an existing database and adds the rule items', () => {
    const old = new Database(':memory:');
    old.pragma('foreign_keys = ON');
    old.exec('CREATE TABLE _migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
    for (const m of migrations.filter((x) => x.id < 5)) {
      old.exec(m.sql);
      old.prepare('INSERT INTO _migrations VALUES (?,?,?)').run(m.id, m.name, 'then');
    }
    old.exec(`INSERT INTO users VALUES ('u1','m','M','manager','x','then');
      INSERT INTO rule_sets VALUES ('ET-PRACTICAL-B','2027.1','{"passMark":70}');
      INSERT INTO devices (id, kit, public_key, status, created_at, created_by) VALUES ('d1','K-01','k','active','then','u1')`);
    migrate(old);
    expect(old.prepare('SELECT username FROM users').all()).toEqual([{ username: 'm' }]);
    expect(JSON.parse((old.prepare('SELECT body FROM rule_sets').get() as { body: string }).body).items).toEqual(RULE_ITEMS);
    expect(old.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(old.pragma('foreign_key_check')).toEqual([]);
    old.prepare("INSERT INTO users VALUES ('u2','a','A','assessor','x','now')").run();
    expect(() => old.prepare("UPDATE devices SET created_by = 'nobody'").run()).toThrow(/FOREIGN KEY/);
  });
});
