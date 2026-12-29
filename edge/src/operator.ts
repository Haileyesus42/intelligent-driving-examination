import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { z } from 'zod';
import type { Candidate } from './recorder.js';

/** What the operator interface needs from the kit. The real kit implements it (service.ts); tests use a fake. */
export interface OperatorBackend {
  check(): { ok: boolean; reasons: string[] };
  status(): {
    recording: boolean; test: { name: string; elapsedSec: number; tamperEvents: number } | null;
    cameras: { name: string; up: boolean }[]; rtkFixedPct: number | null; queued: number; network: string | null;
  };
  begin(c: Candidate): void;
  end(): Promise<string>;
}

export interface OperatorAccount { id: string; name: string; pin: string }
export interface ConsentConfig {
  version: string; text: string;
  /** 'candidate': the candidate taps agree on the tablet. 'operator': the operator attests (weaker; for bench use). */
  mode: 'candidate' | 'operator';
  labels: { agree: string; decline: string; idPrompt: string };
}
export interface OperatorOptions { operators: OperatorAccount[]; centre: string; categories: string[]; consent: ConsentConfig; log?: (m: string) => void; now?: () => number }

const details = z.object({
  name: z.string().trim().min(2).max(80),
  ref: z.string().trim().min(3).max(40),
  category: z.string().max(40),
});
const startBody = details.extend({ consent: z.literal(true, { error: 'Candidate consent must be confirmed' }) });

const MAX_FAILS = 5, LOCK_MS = 60_000, SESSION_MS = 12 * 3600_000, PENDING_MS = 5 * 60_000, MAX_ID_FAILS = 3;
const sha = (s: string) => createHash('sha256').update(s).digest();
const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();

interface Pending { d: z.infer<typeof details>; operatorId: string; expires: number; idFails: number }

/**
 * The tablet interface, served by the kit on its own Wi-Fi. Operators have their own ID and PIN (set in kit.json), so each
 * consent record names who was present. The candidate confirms on the same tablet by re-typing their own ID digits, which must
 * match what the operator entered; that ties the tap to a person but is not a signature, and the operator holds the tablet.
 * It is plain HTTP, so the Wi-Fi itself must be encrypted (WPA2/3 with a strong password). Every action is logged.
 */
export class OperatorServer {
  private server: Server | null = null;
  private sessions = new Map<string, { exp: number; operatorId: string; name: string }>();
  private fails = 0;
  private lockedUntil = 0;
  private pending: Pending | null = null;
  private now: () => number;
  private log: (m: string) => void;
  constructor(private kit: OperatorBackend, private o: OperatorOptions) {
    if (new Set(o.operators.map((x) => x.id)).size !== o.operators.length) throw new Error('Operator ids must be unique');
    this.now = o.now ?? Date.now; this.log = o.log ?? (() => undefined);
  }

  listen(port: number, host = '0.0.0.0'): Promise<number> {
    this.server = createServer((req, res) => { void this.handle(req, res).catch((e) => { this.log(`operator error: ${e}`); send(res, 500, { error: 'Something went wrong' }); }); });
    return new Promise((resolve, reject) => { this.server!.once('error', reject); this.server!.listen(port, host, () => resolve((this.server!.address() as { port: number }).port)); });
  }
  close(): void { this.server?.close(); this.server?.closeAllConnections(); }

  private who(req: IncomingMessage): { operatorId: string; name: string } | null {
    const tok = /(?:^|;\s*)op=([a-f0-9]{64})/.exec(req.headers.cookie ?? '')?.[1];
    const s = tok ? this.sessions.get(tok) : undefined;
    if (!tok || !s) return null;
    if (s.exp < this.now()) { this.sessions.delete(tok); return null; }
    return s;
  }
  private expirePending(): void { if (this.pending && this.pending.expires < this.now()) { this.log('hand-over expired without an answer'); this.pending = null; } }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://kit');
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    if (req.method === 'GET' && url.pathname === '/') {
      res.setHeader('content-security-policy', "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'");
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE); return;
    }
    if (req.method === 'POST') {
      // A cross-site page must not be able to start a test from the operator's browser.
      if (req.headers['x-requested-with'] !== 'fetena') return send(res, 403, { error: 'Missing header' });
      const body = await readJson(req);
      if (body === undefined) return send(res, 400, { error: 'Invalid JSON' });
      if (url.pathname === '/api/login') return this.login(res, body);
      const who = this.who(req);
      if (!who) return send(res, 401, { error: 'Sign in with your operator ID and PIN' });
      this.expirePending();
      switch (url.pathname) {
        case '/api/start': return this.start(res, body, who.operatorId);
        case '/api/handover': return this.handover(res, body, who.operatorId);
        case '/api/consent': return this.consent(res, body);
        case '/api/cancel': this.pending = null; this.log('hand-over cancelled'); return send(res, 200, { ok: true });
        case '/api/stop': return this.stop(res);
        default: return send(res, 404, { error: 'Not found' });
      }
    }
    if (req.method === 'GET' && url.pathname === '/api/state') {
      const who = this.who(req);
      if (!who) return send(res, 401, { error: 'Sign in with your operator ID and PIN' });
      this.expirePending();
      const st = this.kit.status();
      const p = this.pending;
      return send(res, 200, {
        ...st, ready: st.recording ? null : this.kit.check(), centre: this.o.centre, categories: this.o.categories, operator: { id: who.operatorId, name: who.name },
        consent: { version: this.o.consent.version, text: this.o.consent.text, mode: this.o.consent.mode, labels: this.o.consent.labels },
        pending: p ? { name: p.d.name, expiresInSec: Math.max(0, Math.round((p.expires - this.now()) / 1000)) } : null,
      });
    }
    send(res, 404, { error: 'Not found' });
  }

  private login(res: ServerResponse, body: unknown): void {
    const t = this.now();
    if (t < this.lockedUntil) return send(res, 429, { error: `Too many wrong attempts. Try again in ${Math.ceil((this.lockedUntil - t) / 1000)} s` });
    const b = body as { operator?: unknown; pin?: unknown };
    const id = typeof b?.operator === 'string' ? b.operator.trim() : '', pin = typeof b?.pin === 'string' ? b.pin : '';
    const acct = this.o.operators.find((x) => x.id === id);
    // Compare hashes (fixed length) even for an unknown operator, so the response time does not reveal which ids exist.
    const ok = timingSafeEqual(sha(pin), sha(acct?.pin ?? randomBytes(8).toString('hex'))) && !!acct;
    if (ok && acct) {
      this.fails = 0;
      const tok = randomBytes(32).toString('hex');
      this.sessions.set(tok, { exp: t + SESSION_MS, operatorId: acct.id, name: acct.name });
      this.log(`operator ${acct.id} signed in`);
      res.setHeader('set-cookie', `op=${tok}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`);
      return send(res, 200, { ok: true });
    }
    if (++this.fails >= MAX_FAILS) { this.lockedUntil = t + LOCK_MS; this.fails = 0; this.log('operator sign-in locked after repeated wrong attempts'); }
    send(res, 401, { error: 'Wrong operator ID or PIN' });
  }

  private mkCandidate(d: z.infer<typeof details>, consent: NonNullable<Candidate['consent']>): Candidate {
    return { name: d.name, ref: d.ref, category: d.category, centre: this.o.centre, consent };
  }
  private consentRecord(method: 'operator_attested' | 'candidate_on_tablet', operatorId: string): NonNullable<Candidate['consent']> {
    return { confirmedAt: new Date(this.now()).toISOString(), wordingVersion: this.o.consent.version, wordingSha256: createHash('sha256').update(this.o.consent.text).digest('hex'), method, operatorId };
  }

  /** Bench mode only: the operator attests. Refused when the kit is set to require the candidate's own confirmation. */
  private start(res: ServerResponse, body: unknown, operatorId: string): void {
    if (this.o.consent.mode !== 'operator') return send(res, 409, { error: 'This kit requires the candidate to confirm on the tablet' });
    const p = startBody.safeParse(body);
    if (!p.success) return send(res, 422, { error: p.error.issues[0]?.message ?? 'Invalid details' });
    if (!this.o.categories.includes(p.data.category)) return send(res, 422, { error: 'Unknown category' });
    try { this.kit.begin(this.mkCandidate(p.data, this.consentRecord('operator_attested', operatorId))); }
    catch (e) { return send(res, 409, { error: e instanceof Error ? e.message : 'Could not start' }); }
    this.log(`operator ${operatorId} started a test (operator-attested consent, wording ${this.o.consent.version})`);
    send(res, 200, { ok: true });
  }

  private handover(res: ServerResponse, body: unknown, operatorId: string): void {
    const p = details.safeParse(body);
    if (!p.success) return send(res, 422, { error: p.error.issues[0]?.message ?? 'Invalid details' });
    if (!this.o.categories.includes(p.data.category)) return send(res, 422, { error: 'Unknown category' });
    if (this.kit.status().recording) return send(res, 409, { error: 'A test is already running' });
    const chk = this.kit.check();
    if (!chk.ok) return send(res, 409, { error: `Not ready: ${chk.reasons.join('; ')}` });
    this.pending = { d: p.data, operatorId, expires: this.now() + PENDING_MS, idFails: 0 };
    this.log(`operator ${operatorId} handed the tablet to the candidate`);
    send(res, 200, { ok: true });
  }

  private consent(res: ServerResponse, body: unknown): void {
    const p = this.pending;
    if (!p) return send(res, 409, { error: 'Nothing is waiting for the candidate to confirm' });
    const b = body as { agree?: unknown; idConfirm?: unknown };
    if (b?.agree === false) { this.pending = null; this.log('candidate DECLINED; no recording started'); return send(res, 200, { ok: true, declined: true }); }
    if (b?.agree !== true) return send(res, 422, { error: 'Choose agree or do not agree' });
    const typed = typeof b.idConfirm === 'string' ? norm(b.idConfirm) : '';
    if (typed === '' || typed !== norm(p.d.ref)) {
      if (++p.idFails >= MAX_ID_FAILS) { this.pending = null; this.log('hand-over cancelled: ID confirmation failed 3 times'); return send(res, 403, { error: 'The ID digits did not match three times. Ask the operator to start again' }); }
      return send(res, 422, { error: 'That does not match the ID digits the operator entered' });
    }
    this.pending = null;
    try { this.kit.begin(this.mkCandidate(p.d, this.consentRecord('candidate_on_tablet', p.operatorId))); }
    catch (e) { return send(res, 409, { error: e instanceof Error ? e.message : 'Could not start' }); }
    this.log(`candidate confirmed on the tablet (operator ${p.operatorId}, wording ${this.o.consent.version}); test started`);
    send(res, 200, { ok: true });
  }

  private async stop(res: ServerResponse): Promise<void> {
    try { const ref = await this.kit.end(); this.log(`operator stopped the test, queued ${ref}`); send(res, 200, { ok: true, clientRef: ref }); }
    catch (e) { send(res, 409, { error: e instanceof Error ? e.message : 'Could not stop' }); }
  }
}

function send(res: ServerResponse, code: number, body: unknown): void { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); }

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []; let n = 0;
  for await (const c of req) { n += (c as Buffer).length; if (n > 16 * 1024) return undefined; chunks.push(c as Buffer); }
  if (n === 0) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return undefined; }
}

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fetena kit</title><style>
:root{color-scheme:light dark;--bg:light-dark(#f2f5f6,#0a1215);--surf:light-dark(#fff,#111c21);--ink:light-dark(#13232a,#e7eff1);--mut:light-dark(#587077,#94a8ae);--rule:light-dark(#d5dee1,#233339);--teal:light-dark(#0b6e7f,#52bccc);--ok:light-dark(#1f7a3a,#6fcf8a);--bad:light-dark(#c4361a,#ff7d5f)}
*{box-sizing:border-box}body{margin:0;font:18px/1.45 system-ui,sans-serif;background:var(--bg);color:var(--ink)}
main{max-width:640px;margin:0 auto;padding:16px}h1{font-size:22px;margin:4px 0 12px}.card{background:var(--surf);border:1px solid var(--rule);border-radius:14px;padding:16px;margin-bottom:14px}
label{display:block;font-weight:600;margin:12px 0 4px}input,select{width:100%;font:inherit;padding:14px;border-radius:10px;border:1px solid var(--rule);background:var(--bg);color:var(--ink)}
button{font:inherit;font-weight:700;min-height:56px;width:100%;border-radius:12px;border:0;background:var(--teal);color:#fff;margin-top:14px}button.stop{background:var(--bad)}button.alt{background:transparent;color:var(--ink);border:2px solid var(--rule)}button.link{background:none;color:var(--mut);min-height:40px;font-weight:500;text-decoration:underline}button:disabled{opacity:.45}
.row{display:flex;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--rule)}.row:last-child{border:0}.dot{width:14px;height:14px;border-radius:50%;flex:none}.no{background:var(--bad)}
.big{font-size:48px;font-weight:800;text-align:center;font-variant-numeric:tabular-nums}.mut{color:var(--mut);font-size:15px}.err{color:var(--bad);min-height:1.4em;font-weight:600}.chk{display:flex;gap:12px;align-items:flex-start;margin-top:14px}.chk input{width:28px;height:28px;flex:none;margin:2px 0 0}
.ok-note{color:var(--ok);font-weight:700;margin:-4px 0 10px}.ok-note:empty{display:none}
.wording{font-size:24px;line-height:1.5;margin:8px 0 4px}
.rec{display:flex;align-items:center;gap:10px;justify-content:center;color:var(--bad);font-weight:800}.rec i{width:14px;height:14px;border-radius:50%;background:var(--bad);animation:b 1s infinite}@keyframes b{50%{opacity:.2}}
</style></head><body><main id="app"></main><script>
const H={'content-type':'application/json','x-requested-with':'fetena'};let S=null,msg='',note='',busy=false,form={name:'',ref:'',category:'',consent:false};
const $=s=>document.querySelector(s),esc=t=>String(t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
async function call(p,b){const r=await fetch(p,{method:b?'POST':'GET',headers:H,body:b?JSON.stringify(b):undefined});const j=await r.json().catch(()=>({}));if(r.status===401&&p!=='/api/login'){S=null;draw();}return{ok:r.ok,status:r.status,j};}
async function poll(){if(busy)return;const r=await call('/api/state');if(r.ok){S=r.j;if(!form.category)form.category=S.categories[0];}draw();}
function login(){return'<h1>Fetena kit</h1><div class="card"><label for="op">Operator ID</label><input id="op" autocomplete="off" autocapitalize="off"><label for="pin">PIN</label><input id="pin" type="password" inputmode="numeric" autocomplete="off"><div class="err" role="alert" id="fe"></div><button id="go">Sign in</button></div>';}
function mmss(s){s=Math.floor(s);return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');}
function status(){const rd=S.ready;return'<b>'+(rd.ok?'Ready to start':'Not ready')+'</b>'+rd.reasons.map(x=>'<div class="row"><span class="dot no"></span><span>'+esc(x)+'</span></div>').join('')+'<div class="mut" style="margin-top:8px">RTK fixed '+(S.rtkFixedPct??'–')+'% · cameras '+S.cameras.filter(c=>c.up).length+'/'+S.cameras.length+' · '+S.queued+' waiting to upload'+(S.network?' · '+esc(S.network):'')+' · '+esc(S.operator.name)+'</div>';}
function ready(){const cm=S.consent.mode==='candidate';return'<h1>'+esc(S.centre)+'</h1><div class="ok-note" id="nt" role="status"></div><div class="card" id="st"></div>'+
'<div class="card"><label for="n">Candidate name</label><input id="n" value="'+esc(form.name)+'" autocomplete="off"><label for="r">ID digits (the candidate will type these again)</label><input id="r" value="'+esc(form.ref)+'" autocomplete="off"><label for="c">Category</label><select id="c">'+S.categories.map(c=>'<option'+(c===form.category?' selected':'')+'>'+esc(c)+'</option>').join('')+'</select>'+
(cm?'':'<div class="card" style="background:var(--bg);margin:14px 0 0"><div class="mut">Read this to the candidate (wording '+esc(S.consent.version)+')</div><div id="cw" style="margin-top:4px"></div></div><div class="chk"><input id="k" type="checkbox"'+(form.consent?' checked':'')+'><label for="k" style="margin:0;font-weight:500">I read this to the candidate, and they agreed.</label></div>')+
'<div class="err" role="alert" id="fe"></div><button id="start">'+(cm?'Hand tablet to candidate':'Start test')+'</button></div>';}
function cand(){return'<div class="card"><div class="mut">'+esc(S.pending.name)+'</div><div class="wording" id="cw"></div></div><div class="card"><label for="idc">'+esc(S.consent.labels.idPrompt)+'</label><input id="idc" autocomplete="off" inputmode="text"><div class="err" role="alert" id="fe"></div><button id="agree">'+esc(S.consent.labels.agree)+'</button><button class="alt" id="decline">'+esc(S.consent.labels.decline)+'</button></div><button class="link" id="cancel">Operator: cancel</button>';}
function recording(){const t=S.test;return'<div class="card"><div class="rec"><i></i>RECORDING</div><div class="big">'+mmss(t.elapsedSec)+'</div><div style="text-align:center"><b>'+esc(t.name)+'</b></div><div class="mut" style="text-align:center;margin-top:6px">Cameras '+S.cameras.filter(c=>c.up).length+'/'+S.cameras.length+(t.tamperEvents?' · <span style="color:var(--bad)">'+t.tamperEvents+' integrity event(s) noted</span>':'')+'</div></div><div class="err" role="alert" id="fe"></div><button class="stop" id="stop">End test</button>';}
function draw(){const el=$('#app');
if(!S){el.dataset.view='login';el.innerHTML=login();$('#go').onclick=async()=>{const r=await call('/api/login',{operator:$('#op').value,pin:$('#pin').value});msg=r.ok?'':r.j.error||'Failed';if(r.ok)poll();else $('#fe').textContent=msg;};return;}
if(S.recording){if(el.dataset.view!=='rec'){el.dataset.view='rec';el.innerHTML=recording();$('#stop').onclick=async()=>{if(!confirm('End the test now?'))return;busy=true;const r=await call('/api/stop',{});busy=false;if(r.ok){msg='';note='Test saved and queued for upload.';}else msg=r.j.error;poll();};}
$('.big').textContent=mmss(S.test.elapsedSec);$('#fe').textContent=msg;return;}
if(S.pending){if(el.dataset.view!=='cand'){el.dataset.view='cand';msg='';el.innerHTML=cand();$('#cw').textContent=S.consent.text;
$('#agree').onclick=async()=>{const r=await call('/api/consent',{agree:true,idConfirm:$('#idc').value});if(r.ok){note='';poll();}else{$('#fe').textContent=r.j.error;if(r.status===403||/Ask the operator/.test(r.j.error||''))poll();}};
$('#decline').onclick=async()=>{await call('/api/consent',{agree:false});note='The candidate did not agree. No recording was started.';poll();};
$('#cancel').onclick=async()=>{await call('/api/cancel',{});poll();};}return;}
if(el.dataset.view!=='ready'){el.dataset.view='ready';el.innerHTML=ready();
for(const [id,k] of [['n','name'],['r','ref']])$('#'+id).oninput=e=>{form[k]=e.target.value;};$('#c').onchange=e=>{form.category=e.target.value;};if($('#k'))$('#k').onchange=e=>{form.consent=e.target.checked;};if($('#cw'))$('#cw').textContent=S.consent.text;
$('#start').onclick=async()=>{const cm=S.consent.mode==='candidate';const r=await call(cm?'/api/handover':'/api/start',cm?{name:form.name,ref:form.ref,category:form.category}:{name:form.name,ref:form.ref,category:form.category,consent:form.consent});if(r.ok){msg='';note='';if(!cm)form={name:'',ref:'',category:form.category,consent:false};}else msg=r.j.error;poll();};}
$('#nt').textContent=note;$('#st').innerHTML=status();$('#start').disabled=!S.ready.ok;$('#fe').textContent=msg;}
poll();setInterval(poll,1000);
</script></body></html>`;
