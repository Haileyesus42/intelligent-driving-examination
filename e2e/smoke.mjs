// End-to-end smoke test. Starts the built server on a temporary database, drives it in Chromium
// and fails on any console error, failed request or broken flow.
// Usage: npm run build && npm run e2e   (set SHOTS=dir to save screenshots)
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}`;
const PASSWORD = 'Demo-Passw0rd!';
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const dir = mkdtempSync(join(tmpdir(), 'fetena-e2e-'));
const server = spawn('node', ['server/dist/index.js'], {
  env: { ...process.env, NODE_ENV: 'production', JWT_SECRET: 'e2e-secret-e2e-secret-e2e-secret-1234', COOKIE_SECURE: 'false', SEED_ON_START: 'true', DEMO_MODE: 'true', LOGIN_RATE_MAX: '100', DEMO_HISTORY: 'false', PORT: String(PORT), HOST: '127.0.0.1', DATABASE_PATH: join(dir, 'e2e.db'), LOG_LEVEL: 'warn' },
  stdio: ['ignore', 'inherit', 'inherit'],
});

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failures++; };

async function waitReady() {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${BASE}/api/ready`)).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not become ready');
}

const browser = await chromium.launch();
try {
  await waitReady();
  const problems = [];
  let expect401 = false;
  const newPage = async (w = 1280, h = 900) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error' && !(expect401 && /40[134]|422/.test(m.text()))) problems.push(`console: ${m.text()}`); });
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('response', (r) => { if (r.status() >= 500) problems.push(`HTTP ${r.status()} ${r.url()}`); });
    return page;
  };
  const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true }); };
  const signIn = async (page, user) => {
    await page.fill('#u', user); await page.fill('#p', PASSWORD);
    await page.click('button.pri');
    await page.waitForURL((u) => u.pathname !== '/login');
  };
  // Sign in, then open the list of tests.
  const login = async (page, user) => {
    await page.goto(`${BASE}/login`);
    await signIn(page, user);
    await page.waitForURL(/\/(queue|audit)$/);
    if (user !== 'auditor') { await page.goto(`${BASE}/sessions`); await page.waitForSelector('tbody tr'); }
  };

  // Unauthenticated users are sent to sign-in.
  let p = await newPage();
  await p.goto(`${BASE}/sessions`);
  await p.waitForURL(/\/login/);
  check(true, 'redirects to sign-in when signed out');
  await shot(p, '01-login');

  // Wrong password shows an error.
  expect401 = true;
  await p.fill('#u', 'manager'); await p.fill('#p', 'wrong'); await p.click('button.pri');
  await p.waitForSelector('.err:not(:empty)');
  check(true, 'wrong password shows an error');
  expect401 = false;

  // Manager: sessions, replay, report, oversight.
  await signIn(p, 'manager');
  await p.waitForURL(/\/sessions$/);
  check(true, 'sign-in returns to the page that was asked for');
  await p.goto(`${BASE}/queue`);
  await p.waitForSelector('text=Waiting on others');
  check(await p.locator('a.q-item[href="/appeals/A-0093"]').count() === 1, 'the queue lists the open appeal');
  await p.goto(`${BASE}/live`);
  await p.waitForSelector('text=No live feed is connected');
  check(true, 'the live page says it is a template');
  await p.goto(`${BASE}/sessions`);
  await p.waitForSelector('tbody tr');
  check((await p.locator('tbody tr').count()) === 8, 'manager sees 8 sessions');
  await shot(p, '02-sessions');
  await p.click('text=S-0418');
  await p.waitForSelector('.map-svg');
  check(/^pass$/i.test(await p.getByTestId('verdict').innerText()), 'S-0418 shows Pass');
  check((await p.getByTestId('fault').count()) === 6, 'S-0418 lists 6 faults');
  await p.click('button:has-text("Play")');
  await p.waitForTimeout(1200);
  check(/^00:0[1-9]/.test(await p.locator('.fx-clock').innerText()), 'replay advances when playing');
  await p.click('button:has-text("Pause")');
  await p.getByTestId('fault').nth(3).locator('button').click();
  await p.waitForSelector('text=Evidence for fault 4');
  check(true, 'selecting a fault shows its evidence');
  await shot(p, '03-replay');
  check(await p.locator('.map-svg.zoomed').count() === 0, 'review mode shows the whole yard');
  await p.locator('button:text-is("Zoom on fault")').click(); await p.waitForSelector('.map-svg.zoomed');
  await p.locator('[data-testid=fault] button').nth(0).click(); await p.keyboard.press('Space'); await p.waitForSelector('button:has-text("Pause")'); await p.keyboard.press('Space');
  check(true, 'after choosing a fault, Space plays the evidence');
  await p.click('button:text-is("Driver")'); await p.waitForSelector('.cabs');
  check(true, 'driver view toggles');
  await p.click('a:has-text("Candidate report")');
  await p.waitForSelector('.doc');
  check((await p.locator('.ded').count()) === 5, 'report lists 5 confirmed deductions');
  await shot(p, '04-report');
  await p.goto(`${BASE}/sessions/S-0415`);
  await p.waitForSelector('text=No replay: this test was invalid');
  check(true, 'invalid session explains itself instead of showing a replay');
  await p.goto(`${BASE}/oversight`);
  await p.waitForSelector('#trend');
  await shot(p, '05-oversight');
  await p.goto(`${BASE}/audit`);
  await p.waitForSelector('text=No access');
  check(true, 'manager is told they have no access to the audit log');
  // Managers cannot see audit nav.
  check((await p.locator('nav >> text=Audit log').count()) === 0, 'manager has no audit nav item');

  // Reviewer: blind, full appeal path.
  const r = await newPage();
  await login(r, 'r05');
  await r.waitForSelector('tbody tr');
  check((await r.locator('tbody tr').count()) === 1, 'reviewer sees only the assigned session');
  check((await r.locator('tbody').innerText()).includes('Hidden'), 'reviewer cannot see the candidate name');
  await r.goto(`${BASE}/appeals/A-0093`);
  await r.waitForSelector('#ct');
  check(await r.locator('.map-svg.zoomed').count() === 1 && (await r.getByTestId('fault').count()) > 0, 'the appeal opens on the disputed fault with its replay');
  await r.fill('#ct', 'Right camera, 4:11');
  await r.fill('#tx', 'The wheel appears inside the line on the right camera.');
  await r.click('button:has-text("Propose override")');
  await r.waitForSelector('text=the score would go from 78 to 88');
  check(await r.locator('.msg.ai').count() === 0, 'nothing is sent before the decision is confirmed');
  await r.click('button:text-is("Confirm")');
  await r.waitForSelector('.msg.ai');
  check(true, 'AI objection appears after an override is proposed');
  await shot(r, '06-appeal-challenged');
  await r.click('button:has-text("Escalate")');
  await r.click('button:text-is("Confirm")');
  await r.waitForSelector('text=Waiting for the second reviewer');
  check(true, 'override escalates and is not yet in effect');

  // Second reviewer approves.
  const f = await newPage();
  const drawn = (await (await p.request.get(`${BASE}/api/appeals/A-0093`)).json()).secondReviewerName;
  await login(f, drawn.endsWith('F-03') ? 'f03' : 'f02');
  await f.goto(`${BASE}/appeals/A-0093`);
  await f.click('button:has-text("Approve override")');
  await f.waitForSelector('text=The score changes from 78 to 88');
  await f.click('button:text-is("Confirm")');
  await f.waitForSelector('text=Approved. The fault was removed');
  check(true, 'second reviewer approves');

  // Manager sees the new score; auditor verifies the chain.
  await p.goto(`${BASE}/sessions/S-0418`);
  await p.waitForSelector('[data-testid=score]');
  check((await p.getByTestId('score').innerText()) === '88/100', 'score recalculated to 88 after approval');
  const a = await newPage();
  await login(a, 'auditor');
  await a.goto(`${BASE}/audit`);
  await a.click('button:has-text("Verify chain")');
  await a.waitForSelector('text=Chain intact');
  check(/chain intact/i.test(await a.locator('.badge[data-tone=ok]', { hasText: 'Chain intact' }).innerText()), 'audit chain verifies');
  await shot(a, '07-audit');

  // A simulated kit registers, uploads a signed session and its video; the UI shows it verified.
  const sim = spawnSync('npm', ['run', 'sim-device', '--', '--base', BASE, '--kit', 'K-77'], { encoding: 'utf8' });
  check(sim.status === 0 && /uploaded session S-0422: pass, score 95/.test(sim.stdout), 'simulated device uploads a session (score 95)');
  await p.goto(`${BASE}/sessions/S-0422`);
  await p.click('summary:has-text("Details")');
  await p.waitForSelector('[data-testid=integrity]');
  check((await p.getByTestId('integrity').innerText()).includes('3/3'), 'uploaded video shows 3/3 segments verified');
  check(/Candidate consent/i.test(await p.getByTestId('integrity').innerText()) && /Simulated \(mock data\)/.test(await p.getByTestId('integrity').innerText()), 'replay shows the consent line (simulated for the mock kit)');
  await p.goto(`${BASE}/devices`);
  await p.waitForSelector('text=K-77');
  await shot(p, '09-devices');
  check(true, 'Devices page lists the new kit');
  const row = await p.locator('tr', { hasText: 'K-77' }).innerText();
  check(/Needs attention/i.test(row) && /1 camera\(s\) down/.test(row) && /Low battery \(11\.5 V\)/.test(row) && /5\/6 cameras/.test(row), 'Devices page flags a kit with a camera down and a low battery', row.replace(/\n/g, ' | '));


  // ---------------- Candidate portal: release, sign in, read, appeal, request, and what reviewers see
  const mgr = await newPage(); await login(mgr, 'manager');
  await mgr.goto(`${BASE}/sessions/S-0417`);
  await mgr.waitForSelector('text=Release result to candidate');
  await mgr.click('text=Release result to candidate');
  await mgr.waitForSelector('[aria-label="Access code"]');
  const code = (await mgr.locator('[aria-label="Access code"]').innerText()).trim();
  check(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code), `manager releases a result and sees a one-time code (${code.slice(0, 4)}…)`);
  await shot(mgr, '10-release-code');
  await mgr.reload(); await mgr.waitForSelector('text=Not opened yet');
  check(!(await mgr.content()).includes(code), 'the code is not shown again after leaving the page');

  expect401 = true;
  const cp = await newPage(400, 900); // a phone, no staff session
  await cp.goto(`${BASE}/candidate`);
  await cp.fill('#code', code); await cp.fill('#cid', '9999'); await cp.click('button.pri');
  check(await cp.waitForSelector('text=did not match', { timeout: 5000 }).then(() => true, () => false), 'candidate sign-in with the wrong ID is refused with one clear message');
  await cp.fill('#cid', '1782'); await cp.click('button.pri');
  await cp.waitForSelector('text=You passed');
  const body = await cp.innerText('body');
  check(/Meron G\./.test(body) && /pass mark is 70/.test(body), 'candidate sees their own result in plain words');
  check(!/K-04|Reviewer|R-05|Selam|Dawit|Hana T\./.test(body), 'the candidate page shows nothing about staff, kits or other candidates');
  check((await cp.evaluate(() => document.documentElement.scrollWidth)) <= 400, 'the candidate page has no horizontal scroll on a phone');
  check(await cp.locator('text=How to improve').count() > 0 && await cp.locator('text=What was measured').count() > 0, 'each fault explains what was measured and how to improve');
  await shot(cp, '11-candidate-result');

  const staffLeak = await cp.evaluate(async () => (await fetch('/api/sessions', { headers: { 'x-requested-with': 'fetena' } })).status);
  check(staffLeak === 401, 'the candidate cookie cannot open staff data');

  await cp.locator('button', { hasText: 'Ask for a review of this fault' }).first().click();
  await cp.fill('textarea', 'Meron G. here. I stopped before the line and the measurement looks wrong to me.');
  await shot(cp, '12-candidate-appeal-form');
  await cp.click('button:has-text("Send request")');
  await cp.waitForSelector('text=A reviewer is looking at it');
  check(await cp.locator('button:has-text("Ask for a review of this fault")').count() === 0, 'after asking, no second review can be requested');

  await cp.selectOption('#rk', 'delete_data'); await cp.fill('#rn', 'Please delete my video.'); await cp.click('button:has-text("Send to the centre")');
  check(await cp.waitForSelector('text=waiting for the centre', { timeout: 5000 }).then(() => true, () => false), 'candidate can send a data request and see its status');

  // The blind reviewer sees the appeal, with the candidate's own name masked.
  const rv = await newPage(); await login(rv, 'r05');
  await rv.goto(`${BASE}/appeals`); await rv.waitForSelector('a.q-item');
  const ids = await rv.$$eval('a[href^="/appeals/A-"]', (as) => as.map((a) => a.getAttribute('href')));
  const newest = ids.map((h) => h.split('/').pop()).sort().pop();
  await rv.goto(`${BASE}/appeals/${newest}`); await rv.waitForSelector('text=wheel, text=measurement', { timeout: 3000 }).catch(() => {});
  const rtxt = await rv.innerText('body');
  check(!/Meron/.test(rtxt) && /\[name\]/.test(rtxt), "the blind reviewer sees the candidate's statement with their name masked");

  // The manager handles the data request.
  await mgr.goto(`${BASE}/requests`);
  await mgr.waitForSelector('text=Delete recording and data');
  await mgr.fill('textarea', 'Video deleted after checking the retention rule.'); await mgr.click('button:has-text("Record as done")');
  check(await mgr.waitForSelector('text=Done', { timeout: 5000 }).then(() => true, () => false), 'the manager records the data request as handled');
  await shot(mgr, '13-requests');
  await cp.reload(); await cp.waitForSelector('text=answered by the centre');
  check(true, 'the candidate then sees the request as answered');
  expect401 = false;

  // ---------------- Independent scoring: assign two, score both, compare
  await mgr.goto(`${BASE}/sessions/S-0419`);
  await mgr.getByLabel('Assessor S-01').check(); await mgr.getByLabel('Assessor S-02').check();
  await mgr.click('button:text-is("Assign")');
  await mgr.waitForSelector('text=Withdraw');
  check(true, 'manager assigns two assessors');
  const open = async (user) => {
    const page = await newPage(); await page.goto(`${BASE}/login`);
    await signIn(page, user);
    await page.waitForURL(/\/queue$/);
    await page.click('a:has-text("S-0419")');
    await page.waitForSelector('text=Your score sheet');
    return page;
  };
  const one = await open('assessor1');
  const seen = await one.innerText('main');
  check(!/Dawit|K-02|Pilot yard|\b61\b/.test(seen), 'assessor sees neither the candidate nor the system score');
  await one.selectOption('select[aria-label="Rule"]', 'SLOPE_ROLLBACK');
  await one.click('button:has-text("Add at")');
  check((await one.getByTestId('entry').count()) === 1, 'a deduction cites the current time');
  one.once('dialog', (d) => d.dismiss()); await one.locator('nav a:has-text("Queue")').click();
  await one.waitForTimeout(300);
  check(/\/assessments\//.test(one.url()) && (await one.getByTestId('entry').count()) === 1, 'leaving with unsaved entries asks first and keeps them');
  await one.click('button:text-is("Save draft")'); await one.waitForSelector('text=All changes saved');
  await one.reload(); await one.waitForSelector('[data-testid=entry]');
  check(true, 'the draft survives a reload');
  expect401 = true; // a 403 is expected below
  const early = await one.evaluate(async () => (await fetch('/api/sessions/S-0419/comparison')).status);
  check(early === 403, 'no comparison before submitting');
  expect401 = false;
  one.once('dialog', (d) => d.accept()); await one.click('button:text-is("Submit and lock")');
  await one.waitForSelector('text=It can no longer change');
  await one.click('a:has-text("Compare with the system")');
  await one.waitForSelector('table[aria-label="Comparison"]');
  check(/Not submitted/i.test(await one.innerText('table')), 'the other assessment reads Not submitted, not zero');
  const two = await open('assessor2');
  two.once('dialog', (d) => d.accept()); await two.click('button:text-is("Submit and lock")');
  await two.waitForSelector('text=It can no longer change');
  await mgr.goto(`${BASE}/sessions/S-0419/comparison`);
  await mgr.waitForSelector('text=Assessor S-02');
  const table = await mgr.innerText('table');
  check(/97\/100/.test(table) && /100\/100/.test(table) && /61\/100/.test(table), 'comparison shows the system beside both assessors');
  await shot(mgr, '14-comparison');

  // An ended session goes back to sign-in instead of showing an error.
  const x = await newPage(); await login(x, 'manager');
  expect401 = true;
  await x.context().clearCookies();
  await x.locator('nav a:has-text("Insight")').click();
  await x.waitForURL(/\/login/);
  await signIn(x, 'manager');
  await x.waitForURL(/\/oversight$/);
  check(true, 'an expired session asks for sign-in and returns to the page');
  expect401 = false;

  // Wrong addresses say so, in words a person can act on.
  expect401 = true; // and the refused requests below are expected
  for (const path of ['/nonsense', '/sessions/S-9999', '/sessions/not-an-id']) {
    await mgr.goto(`${BASE}${path}`); await mgr.waitForSelector('h1:text-is("Not found")');
    check(await mgr.locator('button:has-text("Try again")').count() === 0 && !/regex|Unexpected token/i.test(await mgr.locator('main').innerText()), `${path} says it is not found`);
  }
  expect401 = false;

  // Filters live in the address, so going back keeps them.
  await mgr.goto(`${BASE}/sessions`); await mgr.waitForSelector('tbody tr');
  await mgr.click('button:text-is("Fail")'); await mgr.fill('input[type=search]', 'Dawit');
  await mgr.waitForURL((u) => u.searchParams.get('filter') === 'fail' && u.searchParams.get('q') === 'Dawit');
  await mgr.locator('tbody tr a').first().click(); await mgr.waitForURL(/S-0419/); await mgr.waitForSelector('[data-testid=fault]');
  await mgr.goBack(); await mgr.waitForSelector('tbody tr');
  check(await mgr.inputValue('input[type=search]') === 'Dawit' && await mgr.locator('button[aria-pressed=true]:text-is("Fail")').count() === 1, 'going back keeps the filter and search');

  // Narrow phone width: no horizontal scroll on any main view.
  const m = await newPage(400, 800);
  await login(m, 'manager');
  for (const path of ['/queue', '/live', '/sessions', '/sessions/S-0418', '/sessions/S-0418/report', '/appeals', '/oversight']) {
    await m.goto(`${BASE}${path}`);
    await m.waitForLoadState('networkidle');
    const w = await m.evaluate(() => document.documentElement.scrollWidth);
    check(w <= 400, `no horizontal scroll at 400px on ${path} (width ${w})`);
  }
  await shot(m, '08-mobile-replay');

  check(problems.length === 0, `no console errors or 5xx responses${problems.length ? ': ' + problems.join(' | ') : ''}`);
} catch (e) {
  console.error(e);
  failures++;
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
