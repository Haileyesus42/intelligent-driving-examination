import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OperatorServer, type ConsentConfig, type OperatorBackend } from './operator.js';
import type { Candidate } from './recorder.js';

const TEXT = 'This test is recorded. Do you agree to be recorded for the test?';
const labels = { agree: 'I agree', decline: 'I do not agree', idPrompt: 'Type your ID digits to confirm' };
let srv: OperatorServer, base: string, t: number, started: Candidate[], recording: boolean, ready: { ok: boolean; reasons: string[] }, logs: string[];
const kit: OperatorBackend = {
  check: () => ready,
  status: () => ({ recording, test: recording ? { name: 'Hana', elapsedSec: 12, tamperEvents: 0 } : null, cameras: [{ name: 'front', up: true }], rtkFixedPct: 100, queued: 1, network: 'metered' }),
  begin: (c) => { if (!ready.ok) throw new Error(`Pre-test check failed: ${ready.reasons.join('; ')}`); started.push(c); recording = true; },
  end: async () => { if (!recording) throw new Error('No test is running'); recording = false; return 'ref-1'; },
};
const make = async (mode: ConsentConfig['mode'] = 'candidate') => {
  srv?.close(); logs = [];
  srv = new OperatorServer(kit, {
    operators: [{ id: 'abebe.k', name: 'Abebe K.', pin: '482915' }, { id: 'sara.t', name: 'Sara T.', pin: '730264' }],
    centre: 'Pilot yard 1', categories: ['Private car', 'Motorcycle'], consent: { version: 'v7', text: TEXT, mode, labels }, now: () => t, log: (m) => logs.push(m),
  });
  base = `http://127.0.0.1:${await srv.listen(0, '127.0.0.1')}`;
};
beforeEach(async () => { t = 1_000_000; started = []; recording = false; ready = { ok: true, reasons: [] }; await make(); });
afterEach(() => srv.close());

const H = { 'content-type': 'application/json', 'x-requested-with': 'fetena' };
const post = (p: string, body: unknown, cookie = '', headers: Record<string, string> = H) => fetch(base + p, { method: 'POST', headers: { ...headers, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const signIn = async (operator = 'abebe.k', pin = '482915') => (await post('/api/login', { operator, pin })).headers.get('set-cookie')!.split(';')[0]!;
const state = async (c: string) => (await fetch(base + '/api/state', { headers: { cookie: c } })).json();
const d = { name: 'Hana Alemu', ref: '4821', category: 'Private car' };

describe('sign-in', () => {
  it('serves the page without credentials, but nothing else', async () => {
    const r = await fetch(base + '/');
    expect(r.status).toBe(200); expect(await r.text()).toContain('Fetena kit');
    expect(r.headers.get('content-security-policy')).toMatch(/frame-ancestors 'none'/);
    expect((await fetch(base + '/api/state')).status).toBe(401);
    for (const p of ['/api/handover', '/api/consent', '/api/start', '/api/stop', '/api/cancel']) expect((await post(p, d)).status).toBe(401);
  });
  it('identifies the operator, with an HttpOnly SameSite=Strict cookie', async () => {
    const r = await post('/api/login', { operator: 'sara.t', pin: '730264' });
    expect(r.headers.get('set-cookie')).toMatch(/HttpOnly.*SameSite=Strict/);
    expect((await state(r.headers.get('set-cookie')!.split(';')[0]!)).operator).toEqual({ id: 'sara.t', name: 'Sara T.' });
  });
  it("rejects another operator's PIN, an unknown id, and odd input, without saying which part was wrong", async () => {
    const bodies = [{ operator: 'abebe.k', pin: '730264' }, { operator: 'nobody', pin: '482915' }, { operator: 5, pin: 482915 }, { operator: 'abebe.k' }, {}];
    for (const b of bodies) { const r = await post('/api/login', b); expect(r.status).toBe(401); expect((await r.json()).error).toBe('Wrong operator ID or PIN'); t += 61_000; }
  });
  it('locks sign-in after five wrong attempts, then recovers', async () => {
    for (let i = 0; i < 5; i++) expect((await post('/api/login', { operator: 'abebe.k', pin: '000000' })).status).toBe(401);
    const locked = await post('/api/login', { operator: 'abebe.k', pin: '482915' });
    expect(locked.status).toBe(429); expect((await locked.json()).error).toMatch(/60 s/);
    t += 61_000; expect((await post('/api/login', { operator: 'abebe.k', pin: '482915' })).status).toBe(200);
  });
  it('expires sessions after 12 hours', async () => { const c = await signIn(); t += 13 * 3600_000; expect((await fetch(base + '/api/state', { headers: { cookie: c } })).status).toBe(401); });
  it('requires the custom header on writes', async () => { const c = await signIn(); expect((await post('/api/handover', d, c, { 'content-type': 'text/plain' })).status).toBe(403); });
  it('rejects malformed bodies', async () => { expect((await fetch(base + '/api/login', { method: 'POST', headers: H, body: '{nope' })).status).toBe(400); });
  it('refuses two operators with the same id', () => {
    expect(() => new OperatorServer(kit, { operators: [{ id: 'a1', name: 'A', pin: '111111' }, { id: 'a1', name: 'B', pin: '222222' }], centre: 'x', categories: ['c'], consent: { version: 'v', text: TEXT, mode: 'candidate', labels } })).toThrow(/unique/);
  });
});

describe('candidate confirms on the tablet', () => {
  it('hand-over does not start recording; the candidate agreeing with the right ID does, and the record names the operator', async () => {
    const c = await signIn('sara.t', '730264');
    expect((await post('/api/handover', d, c)).status).toBe(200);
    expect(started).toHaveLength(0);
    const s = await state(c);
    expect(s.pending).toMatchObject({ name: 'Hana Alemu' }); expect(s.consent).toMatchObject({ version: 'v7', text: TEXT, mode: 'candidate' });
    expect((await post('/api/consent', { agree: true, idConfirm: ' 4821 ' }, c)).status).toBe(200);
    expect(started).toEqual([{ ...d, centre: 'Pilot yard 1', consent: { confirmedAt: new Date(t).toISOString(), wordingVersion: 'v7', wordingSha256: createHash('sha256').update(TEXT).digest('hex'), method: 'candidate_on_tablet', operatorId: 'sara.t' } }]);
    expect((await state(c)).pending).toBeNull();
  });
  it('a wrong ID is refused, and three wrong ones cancel the hand-over', async () => {
    const c = await signIn(); await post('/api/handover', d, c);
    for (let i = 0; i < 2; i++) { const r = await post('/api/consent', { agree: true, idConfirm: '9999' }, c); expect(r.status).toBe(422); }
    const last = await post('/api/consent', { agree: true, idConfirm: '9999' }, c);
    expect(last.status).toBe(403);
    expect((await state(c)).pending).toBeNull(); expect(started).toHaveLength(0);
  });
  it('an empty ID is refused', async () => { const c = await signIn(); await post('/api/handover', d, c); expect((await post('/api/consent', { agree: true, idConfirm: '' }, c)).status).toBe(422); expect(started).toHaveLength(0); });
  it('declining starts nothing and clears the hand-over', async () => {
    const c = await signIn(); await post('/api/handover', d, c);
    expect(await (await post('/api/consent', { agree: false }, c)).json()).toEqual({ ok: true, declined: true });
    expect(started).toHaveLength(0); expect((await state(c)).pending).toBeNull();
    expect(logs.some((l) => /DECLINED/.test(l))).toBe(true);
  });
  it('rejects an ambiguous answer', async () => { const c = await signIn(); await post('/api/handover', d, c); expect((await post('/api/consent', { idConfirm: '4821' }, c)).status).toBe(422); expect(started).toHaveLength(0); });
  it('a hand-over expires after 5 minutes', async () => {
    const c = await signIn(); await post('/api/handover', d, c); t += 5 * 60_000 + 1000;
    expect((await state(c)).pending).toBeNull();
    expect((await post('/api/consent', { agree: true, idConfirm: '4821' }, c)).status).toBe(409); expect(started).toHaveLength(0);
  });
  it('consent with nothing pending is refused', async () => { const c = await signIn(); expect((await post('/api/consent', { agree: true, idConfirm: '4821' }, c)).status).toBe(409); });
  it('the operator can cancel', async () => { const c = await signIn(); await post('/api/handover', d, c); await post('/api/cancel', {}, c); expect((await state(c)).pending).toBeNull(); });
  it('will not hand over when the kit is not ready, or while recording, or with bad details', async () => {
    const c = await signIn();
    ready = { ok: false, reasons: ['A camera is not delivering video'] };
    const r = await post('/api/handover', d, c); expect(r.status).toBe(409); expect((await r.json()).error).toMatch(/camera/);
    ready = { ok: true, reasons: [] };
    expect((await post('/api/handover', { ...d, name: 'A' }, c)).status).toBe(422);
    expect((await post('/api/handover', { ...d, category: 'Bus' }, c)).status).toBe(422);
    recording = true; expect((await post('/api/handover', d, c)).status).toBe(409);
  });
  it('the operator cannot bypass the candidate in candidate mode', async () => {
    const c = await signIn();
    const r = await post('/api/start', { ...d, consent: true }, c);
    expect(r.status).toBe(409); expect((await r.json()).error).toMatch(/candidate to confirm/); expect(started).toHaveLength(0);
  });
  it('if the kit stops being ready between hand-over and agreement, nothing starts and the candidate is told', async () => {
    const c = await signIn(); await post('/api/handover', d, c); ready = { ok: false, reasons: ['GPS is not RTK fixed'] };
    const r = await post('/api/consent', { agree: true, idConfirm: '4821' }, c);
    expect(r.status).toBe(409); expect(started).toHaveLength(0);
  });
});

describe('operator-attested mode (bench use)', () => {
  beforeEach(async () => { await make('operator'); });
  it('starts only with the tick, and records the weaker method', async () => {
    const c = await signIn();
    expect((await (await post('/api/start', { ...d, consent: false }, c)).json()).error).toMatch(/consent/i);
    expect((await post('/api/start', { ...d, consent: true }, c)).status).toBe(200);
    expect(started[0]!.consent).toMatchObject({ method: 'operator_attested', operatorId: 'abebe.k' });
  });
});

describe('running tests', () => {
  it('stops a running test; a second stop is a clean error', async () => {
    const c = await signIn(); recording = true;
    expect(await (await post('/api/stop', {}, c)).json()).toEqual({ ok: true, clientRef: 'ref-1' });
    expect((await post('/api/stop', {}, c)).status).toBe(409);
  });
});
