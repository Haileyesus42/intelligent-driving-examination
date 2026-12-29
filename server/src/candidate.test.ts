import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { verifyAudit } from './audit.js';
import { formatCode, idMatches, newCode, normaliseCode, redactName, signCandidateToken, verifyCandidateToken } from './candidate.js';
import { loadConfig } from './config.js';
import { openDb, type DB } from './db.js';
import { DEMO_PASSWORD } from './seed/data.js';
import { seedDatabase } from './seed/run.js';

let app: FastifyInstance, db: DB;
beforeEach(async () => {
  const cfg = loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:', LOGIN_RATE_MAX: '1000', WEB_DIST: '/nonexistent' } as NodeJS.ProcessEnv);
  db = openDb(':memory:'); seedDatabase(db); app = await buildApp(cfg, db);
});
afterEach(async () => { await app.close(); db.close(); });

const H = { 'x-requested-with': 'fetena' };
async function staff(username: string) {
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { username, password: DEMO_PASSWORD } });
  return { ...H, cookie: `fetena_token=${r.cookies.find((c) => c.name === 'fetena_token')!.value}` };
}
const release = async (sessionId: string) => (await app.inject({ method: 'POST', url: `/api/sessions/${sessionId}/candidate-access`, headers: await staff('manager') })).json() as { code: string; expiresAt: string; appealUntil: string };
const cLogin = (code: string, id: string) => app.inject({ method: 'POST', url: '/api/candidate/login', headers: H, payload: { code, id } });
async function candidate(sessionId: string, id: string) {
  const { code } = await release(sessionId);
  const r = await cLogin(code, id); expect(r.statusCode).toBe(200);
  const c = r.cookies.find((x) => x.name === 'fetena_cand')!;
  expect(c.httpOnly).toBe(true); expect(c.sameSite).toBe('Strict');
  return { ...H, cookie: `fetena_cand=${c.value}` };
}
const me = (h: Record<string, string>) => app.inject({ method: 'GET', url: '/api/candidate/me', headers: h });
const appeal = (h: Record<string, string>, body: unknown) => app.inject({ method: 'POST', url: '/api/candidate/appeals', headers: h, payload: body as object });

describe('access codes', () => {
  it('keeps the first appeal deadline when a new code is issued', async () => {
    const first = await release('S-0418');
    const moved = new Date(Date.now() + 60_000).toISOString();
    db.prepare("UPDATE candidate_access SET appeal_until = ? WHERE session_id = 'S-0418'").run(moved);
    const again = await release('S-0418');
    expect(again.code).not.toBe(first.code);
    expect(again.appealUntil).toBe(moved);
    expect(db.prepare("SELECT appeal_until FROM candidate_access WHERE session_id = 'S-0418'").get()).toEqual({ appeal_until: moved });
  });
  it('are 12 unambiguous characters, formatted in groups, and parsed leniently', () => {
    const c = newCode(); expect(c).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{12}$/);
    expect(formatCode(c)).toMatch(/^.{4}-.{4}-.{4}$/);
    expect(normaliseCode(` ${formatCode(c).toLowerCase()} `)).toBe(c);
    for (const bad of ['', 'SHORT', 'O0O0-I1I1-LLLL', c + 'A', '!!!!-!!!!-!!!!']) expect(normaliseCode(bad)).toBeNull();
    expect(new Set(Array.from({ length: 200 }, newCode)).size).toBe(200);
  });
  it('the ID check needs 4+ characters that end the reference on file', () => {
    expect(idMatches('Fayda ••••4821', '4821')).toBe(true);
    expect(idMatches('Fayda ••••4821', ' fayda 4821 ')).toBe(true);
    for (const t of ['821', '4822', '', '48', 'fayda']) expect(idMatches('Fayda ••••4821', t)).toBe(false);
  });
  it('candidate tokens are not staff tokens, and expire, and cannot be altered', () => {
    const t = signCandidateToken('secret-a'.repeat(5), 'S-0001', 2000);
    expect(verifyCandidateToken('secret-a'.repeat(5), t, 1000)).toBe('S-0001');
    expect(verifyCandidateToken('secret-a'.repeat(5), t, 2001)).toBeNull();
    expect(verifyCandidateToken('secret-b'.repeat(5), t, 1000)).toBeNull();
    const [body, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ sid: 'S-9999', exp: 9e9 })).toString('base64url');
    expect(verifyCandidateToken('secret-a'.repeat(5), `${forged}.${sig}`, 1000)).toBeNull();
    expect(verifyCandidateToken('secret-a'.repeat(5), body, 1000)).toBeNull();
    expect(verifyCandidateToken('secret-a'.repeat(5), undefined, 1000)).toBeNull();
  });
});

describe('releasing a result (staff)', () => {
  it('only a manager can release; the code is shown once and only a hash is stored', async () => {
    for (const u of ['r05', 'f02', 'auditor']) expect((await app.inject({ method: 'POST', url: '/api/sessions/S-0417/candidate-access', headers: await staff(u) })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/sessions/S-0417/candidate-access' })).statusCode).toBe(403); // no csrf header
    const r = await release('S-0417');
    expect(r.code).toMatch(/^.{4}-.{4}-.{4}$/);
    const row = db.prepare('SELECT code_hash FROM candidate_access WHERE session_id = ?').get('S-0417') as { code_hash: string };
    expect(row.code_hash).not.toContain(normaliseCode(r.code)!);
    expect(JSON.stringify(db.prepare('SELECT * FROM audit_events').all())).not.toContain(normaliseCode(r.code)!);
    expect(Date.parse(r.appealUntil)).toBeGreaterThan(Date.now());
  });
  it('will not release a result that is still being scored, and reissuing replaces the old code', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/sessions/S-0421/candidate-access', headers: await staff('manager') })).statusCode).toBe(409);
    const a = await release('S-0417'), b = await release('S-0417');
    expect((await cLogin(a.code, '1782')).statusCode).toBe(401);
    expect((await cLogin(b.code, '1782')).statusCode).toBe(200);
  });
  it('shows managers the access status but never the code', async () => {
    await release('S-0417');
    const r = (await app.inject({ method: 'GET', url: '/api/sessions/S-0417/candidate-access', headers: await staff('manager') })).json();
    expect(r.access).toMatchObject({ locked: false, lastLoginAt: null }); expect(JSON.stringify(r)).not.toMatch(/code/i);
  });
});

describe('candidate sign-in', () => {
  it('needs both the code and the ID digits, and gives one answer for every failure', async () => {
    const { code } = await release('S-0417');
    const wrong = [await cLogin(code, '9999'), await cLogin('AAAA-AAAA-AAAA', '1782'), await cLogin('', ''), await cLogin(code, '178')];
    for (const r of wrong) { expect(r.statusCode).toBe(401); expect(r.json().error.code).toBe('bad_login'); }
    expect((await cLogin(code, '1782')).statusCode).toBe(200);
  });
  it("one candidate's code does not open another candidate's result", async () => {
    const { code } = await release('S-0417');
    expect((await cLogin(code, '9154')).statusCode).toBe(401); // Selam's digits
  });
  it('locks after five wrong ID attempts, even for the right ID, and says so', async () => {
    const { code } = await release('S-0417');
    for (let i = 0; i < 5; i++) expect((await cLogin(code, '0000')).statusCode).toBe(401);
    const r = await cLogin(code, '1782');
    expect(r.statusCode).toBe(429); expect(r.json().error.code).toBe('locked');
    db.prepare('UPDATE candidate_access SET locked_until = ?').run(new Date(Date.now() - 1000).toISOString());
    expect((await cLogin(code, '1782')).statusCode).toBe(200);
  });
  it('rejects an expired code and rate-limits guessing by address', async () => {
    const { code } = await release('S-0417');
    db.prepare('UPDATE candidate_access SET expires_at = ?').run(new Date(Date.now() - 1000).toISOString());
    expect((await cLogin(code, '1782')).json().error.code).toBe('expired');
    let limited = 0;
    for (let i = 0; i < 14; i++) if ((await cLogin('AAAA-AAAA-AAAA', '0000')).statusCode === 429) limited++;
    expect(limited).toBeGreaterThan(0);
  });
  it('the cookie only works on candidate routes, and a candidate token is useless as a staff token', async () => {
    const h = await candidate('S-0417', '1782');
    const token = h.cookie!.split('=')[1]!;
    for (const url of ['/api/sessions', '/api/sessions/S-0417', '/api/appeals', '/api/devices', '/api/audit']) {
      expect((await app.inject({ method: 'GET', url, headers: { cookie: `fetena_token=${token}` } })).statusCode).toBe(401);
      expect((await app.inject({ method: 'GET', url, headers: h })).statusCode).toBe(401);
    }
  });
  it('a staff session cannot read the candidate portal', async () => {
    expect((await me(await staff('manager'))).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/candidate/me' })).statusCode).toBe(401);
  });
  it('stops working at once if the access is withdrawn or expires', async () => {
    const h = await candidate('S-0417', '1782');
    expect((await me(h)).statusCode).toBe(200);
    db.prepare('UPDATE candidate_access SET expires_at = ?').run(new Date(Date.now() - 1000).toISOString());
    expect((await me(h)).statusCode).toBe(401);
  });
});

describe('what the candidate sees', () => {
  it('own result, faults with explanations and tips, and nothing internal', async () => {
    const h = await candidate('S-0417', '1782');
    const r = (await me(h)).json();
    expect(r).toMatchObject({ reference: 'S-0417', name: 'Meron G.', state: 'pass', passMark: 70, appealWindow: { open: true, canAppeal: true } });
    expect(r.score).toBeGreaterThanOrEqual(70); expect(r.faults.length).toBeGreaterThan(0);
    expect(r.faults[0]).toEqual(expect.objectContaining({ title: expect.any(String), tip: expect.any(String), timeSec: expect.any(Number), status: expect.any(String) }));
    const json = JSON.stringify(r);
    for (const secret of ['u-r05', 'Reviewer R-05', 'K-04', '"kit"', 'confidence', 'measurements', 'deviceId', 'ruleId', 'second_reviewer', 'code_hash']) expect(json).not.toContain(secret);
    expect(json).not.toContain('Selam'); expect(json).not.toContain('Dawit');
  });
  it('an invalid test shows the reason and cannot be appealed', async () => {
    const h = await candidate('S-0415', '2268');
    const r = (await me(h)).json();
    expect(r).toMatchObject({ state: 'invalid', score: null, appealWindow: { canAppeal: false } }); expect(r.stateNote).toMatch(/Free re-test|re-test/i);
    expect((await appeal(h, { faultId: 1, text: 'This should not be allowed at all.' })).statusCode).toBe(409);
  });
});

describe('asking for a review', () => {
  it('creates an appeal for a counted fault that the reviewer sees without the candidate name', async () => {
    const h = await candidate('S-0417', '1782');
    const faultId = (await me(h)).json().faults.find((f: { status: string }) => f.status === 'confirmed').id;
    const r = await appeal(h, { faultId, text: 'Meron G. here: my wheel was not over the line, I checked it.' });
    expect(r.statusCode).toBe(200);
    const after = (await me(h)).json();
    expect(after.appeal).toMatchObject({ id: r.json().appealId, faultId, status: 'A reviewer is looking at it', decided: false });
    expect(after.appealWindow.canAppeal).toBe(false);
    const rev = await staff('r05');
    const a = (await app.inject({ method: 'GET', url: `/api/appeals/${r.json().appealId}`, headers: rev })).json();
    expect(JSON.stringify(a)).not.toMatch(/Meron/i);
    expect(a.candidateStatements[0].text).toContain('[name]');
    const mgr = (await app.inject({ method: 'GET', url: `/api/appeals/${r.json().appealId}`, headers: await staff('manager') })).json();
    expect(mgr.candidateStatements[0].text).toContain('Meron');
  });
  it('is refused for a second appeal, a bad fault, an overturned fault, an unknown fault, short text, or after the window', async () => {
    const h = await candidate('S-0417', '1782');
    const faults = (await me(h)).json().faults as { id: number; status: string }[];
    const ok = faults.find((f) => f.status === 'confirmed')!;
    expect((await appeal(h, { faultId: 999, text: 'A long enough statement here.' })).statusCode).toBe(422);
    expect((await appeal(h, { faultId: ok.id, text: 'too short' })).statusCode).toBe(422);
    expect((await appeal(h, { faultId: ok.id, text: 'x'.repeat(1001) })).statusCode).toBe(422);
    db.prepare("UPDATE faults SET status = 'overturned_auto' WHERE session_id = 'S-0417' AND id = ?").run(ok.id);
    expect((await appeal(h, { faultId: ok.id, text: 'A long enough statement here.' })).statusCode).toBe(422);
    db.prepare("UPDATE faults SET status = 'confirmed' WHERE session_id = 'S-0417' AND id = ?").run(ok.id);
    db.prepare('UPDATE candidate_access SET appeal_until = ?').run(new Date(Date.now() - 1000).toISOString());
    expect((await appeal(h, { faultId: ok.id, text: 'A long enough statement here.' })).json().error.code).toBe('window_closed');
    db.prepare('UPDATE candidate_access SET appeal_until = ?').run(new Date(Date.now() + 86400000).toISOString());
    expect((await appeal(h, { faultId: ok.id, text: 'A long enough statement here.' })).statusCode).toBe(200);
    expect((await appeal(h, { faultId: ok.id, text: 'A long enough statement here.' })).json().error.code).toBe('already_appealed');
  });
  it('reports the outcome in plain words, including a removed fault and the new score', async () => {
    const h = await candidate('S-0417', '1782');
    const before = (await me(h)).json();
    const f = before.faults.find((x: { status: string }) => x.status === 'confirmed');
    const a = (await appeal(h, { faultId: f.id, text: 'The sensor was wrong at that moment.' })).json().appealId;
    db.prepare("UPDATE appeals SET stage = 'approved' WHERE id = ?").run(a);
    db.prepare("UPDATE faults SET status = 'overturned_override', status_note = 'Removed after review' WHERE session_id = 'S-0417' AND id = ?").run(f.id);
    const after = (await me(h)).json();
    expect(after.appeal).toMatchObject({ decided: true, status: expect.stringMatching(/removed and your score has been updated/) });
    expect(after.score).toBeGreaterThanOrEqual(before.score);
    expect(after.faults.find((x: { id: number }) => x.id === f.id)).toMatchObject({ status: 'overturned_override', statusNote: 'Removed after review' });
  });
  it('writes every candidate action to the audit chain, without the code, and the chain stays intact', async () => {
    const h = await candidate('S-0417', '1782');
    const f = (await me(h)).json().faults.find((x: { status: string }) => x.status === 'confirmed');
    await appeal(h, { faultId: f.id, text: 'The sensor was wrong at that moment.' });
    const actions = (db.prepare('SELECT action FROM audit_events').all() as { action: string }[]).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['candidate.access_issued', 'candidate.login', 'candidate.appeal_created']));
    expect(verifyAudit(db).ok).toBe(true);
  });
});

describe('requests about the candidate\'s data', () => {
  it('are recorded, limited to three open, and handled by a manager who must say what was done', async () => {
    const h = await candidate('S-0417', '1782');
    for (let i = 0; i < 3; i++) expect((await app.inject({ method: 'POST', url: '/api/candidate/requests', headers: h, payload: { kind: 'delete_data', note: 'Please delete my video.' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/api/candidate/requests', headers: h, payload: { kind: 'withdraw_consent', note: '' } })).json().error.code).toBe('too_many');
    expect((await app.inject({ method: 'POST', url: '/api/candidate/requests', headers: h, payload: { kind: 'sell_data', note: '' } })).statusCode).toBe(422);
    const m = await staff('manager');
    const list = (await app.inject({ method: 'GET', url: '/api/candidate-requests', headers: m })).json().requests;
    expect(list).toHaveLength(3); expect(list[0]).toMatchObject({ sessionId: 'S-0417', kind: 'delete_data', status: 'open' });
    expect((await app.inject({ method: 'GET', url: '/api/candidate-requests', headers: await staff('r05') })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: `/api/candidate-requests/${list[0].id}/close`, headers: m, payload: { note: 'ok' } })).statusCode).toBe(422);
    expect((await app.inject({ method: 'POST', url: `/api/candidate-requests/${list[0].id}/close`, headers: m, payload: { note: 'Video deleted after the legal hold check.' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: `/api/candidate-requests/${list[0].id}/close`, headers: m, payload: { note: 'Again, same thing.' } })).statusCode).toBe(404);
    expect((await me(h)).json().requests.map((r: { status: string }) => r.status)).toEqual(expect.arrayContaining(['closed', 'open']));
  });
});

describe('name masking', () => {
  it('masks each name part of 3+ letters, any case, and leaves other words alone', () => {
    expect(redactName('I am hana alemu; HANA says the line was fine.', 'Hana Alemu')).toBe('I am [name] [name]; [name] says the line was fine.');
    expect(redactName('Al was there', 'Al B.')).toBe('Al was there');
    expect(redactName('regex (chars) [x] ok', 'a.b (c) [x]')).toBe('regex (chars) [x] ok');
  });
});
