import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, candidateApi } from '../api';
import { useAuth } from '../auth';
import { dateTimeOf, mmss } from '../format';
import type { CandidateFault, CandidateReport } from '../types';

const field = { fontSize: 18, border: '1px solid var(--rule)', borderRadius: 10, background: 'var(--surf)', padding: '12px 14px', width: '100%', minHeight: 48, color: 'var(--ink)' } as const;
const KIND: Record<string, string> = { withdraw_consent: 'Withdraw my consent', delete_data: 'Delete my recording and data', correct_details: 'Correct my details' };
const SEVERITY: Record<string, string> = { minor: 'Minor', serious: 'Serious', critical: 'Critical: this alone fails the test' };

/** Candidate-facing results page. Separate sign-in from staff: an access code from the centre plus the candidate's own ID digits. */
export function CandidatePage() {
  const { demoMode } = useAuth();
  const [report, setReport] = useState<CandidateReport | null | undefined>(undefined); // undefined = still checking
  const load = useCallback(async () => {
    try { setReport(await candidateApi.me()); } catch (e) { if (e instanceof ApiError && e.status === 401) setReport(null); else setReport(null); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const out = async () => { await candidateApi.logout().catch(() => undefined); setReport(null); };

  return (
    <div style={{ maxWidth: 680, margin: '0 auto', padding: '16px 14px 60px' }}>
      <div className="logo" style={{ color: 'var(--teal-d)', justifyContent: 'center', margin: '8px 0 14px' }}><span className="mark"><i /></span>Fetena</div>
      {demoMode && <p className="pill-demo" style={{ display: 'block', textAlign: 'center', marginBottom: 12 }}>Mock data · demo mode</p>}
      {report === undefined ? <p className="note" role="status">Loading…</p> : report === null ? <SignIn onDone={load} /> : <Report r={report} reload={load} signOut={out} />}
    </div>
  );
}

function SignIn({ onDone }: { onDone: () => Promise<void> }) {
  const [code, setCode] = useState(''); const [id, setId] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await candidateApi.login(code, id); await onDone(); }
    catch (x) { setErr(x instanceof Error ? x.message : 'Could not sign in'); }
    finally { setBusy(false); }
  };
  return (
    <form className="card form" onSubmit={(e) => void submit(e)} aria-labelledby="ch">
      <h1 id="ch" style={{ fontSize: 24 }}>See your driving test result</h1>
      <p className="note">Use your access code and the last digits of your ID.</p>
      <div><label htmlFor="code">Access code</label><input id="code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX-XXXX" required style={{ ...field, letterSpacing: 2 }} /></div>
      <div><label htmlFor="cid">Last digits of your ID</label><input id="cid" value={id} onChange={(e) => setId(e.target.value)} autoComplete="off" inputMode="text" placeholder="At least 4" required style={field} /></div>
      <p className="err" role="alert">{err}</p>
      <button className="pri" disabled={busy} style={{ minHeight: 52, fontSize: 18 }}>{busy ? 'Checking…' : 'Show my result'}</button>
      <p className="note">Ask the centre for a code. 5 wrong tries lock it for 15 minutes.</p>
    </form>
  );
}

function Report({ r, reload, signOut }: { r: CandidateReport; reload: () => Promise<void>; signOut: () => Promise<void> }) {
  const counted = r.faults.filter((f) => f.status === 'confirmed');
  return (
    <>
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="note">{r.reference} · {r.category} · {r.centre}</div>
        <div style={{ fontWeight: 700, fontSize: 18 }}>{r.name}</div>
        <div className="note">{dateTimeOf(r.startedAt)}</div>
      </div>
      <Verdict r={r} />
      {r.domains.length > 0 && (
        <div className="card" style={{ marginBottom: 14 }}>
          <h2>Your score by area</h2>
          <div style={{ display: 'grid', gap: 10, marginTop: 8 }}>
            {r.domains.map((d) => (
              <div key={d.id} className="bar" role="img" aria-label={`${d.name}: ${d.earned} of ${d.max}`}>
                <span>{d.name}</span><span className="tr"><span className={`fi${d.earned / d.max < 0.7 ? ' o' : ''}`} style={{ width: `${(d.earned / d.max) * 100}%` }} /></span><em>{d.earned}/{d.max}</em>
              </div>))}
          </div>
        </div>)}
      {r.faults.length > 0 && (
        <section aria-labelledby="fh" style={{ marginBottom: 14 }}>
          <h2 id="fh" style={{ margin: '4px 0 10px' }}>What cost you points</h2>
          <div style={{ display: 'grid', gap: 10 }}>{r.faults.map((f) => <FaultCard key={f.id} f={f} r={r} reload={reload} />)}</div>
        </section>)}
      {r.faults.length === 0 && r.state !== 'invalid' && r.state !== 'scoring' && <div className="card" style={{ marginBottom: 14 }}><b>No faults were counted against you.</b></div>}
      {r.appeal && (
        <div className="card" style={{ marginBottom: 14 }} role="status">
          <h2>Your review request</h2>
          <p style={{ marginTop: 6 }}><b>{r.appeal.status}</b></p>
          <p className="note">Review of fault {r.appeal.faultId} requested {dateTimeOf(r.appeal.createdAt)}.{!r.appeal.decided && ' The reviewer does not see your name.'}</p>
        </div>)}
      {r.appealWindow.canAppeal && counted.length > 0 && <p className="note" style={{ marginBottom: 14 }}>One fault can be reviewed until {dateTimeOf(r.appealWindow.until)}.</p>}
      {!r.appeal && !r.appealWindow.open && (r.state === 'pass' || r.state === 'fail') && <p className="note" style={{ marginBottom: 14 }}>Review window closed on {dateTimeOf(r.appealWindow.until)}.</p>}
      {r.positives.length > 0 && (
        <div className="card" style={{ marginBottom: 14 }}>
          <h2>What you did well</h2>
          <ul style={{ margin: '8px 0 0', paddingLeft: 20 }}>{r.positives.map((p) => <li key={p.timeSec + p.text}>{p.text} <span className="note">({mmss(p.timeSec)})</span></li>)}</ul>
        </div>)}
      <YourData r={r} reload={reload} />
      <button onClick={() => void signOut()} style={{ minHeight: 48, width: '100%', marginTop: 8 }}>Sign out</button>
    </>
  );
}

function Verdict({ r }: { r: CandidateReport }) {
  let head: ReactNode, sub: ReactNode, tone = 'neu';
  if (r.state === 'pass') { tone = 'ok'; head = 'You passed'; sub = `Your score is ${r.score} out of 100. The pass mark is ${r.passMark}.`; }
  else if (r.state === 'fail') { tone = 'bad'; head = 'You did not pass this time'; sub = r.failedByFault ? 'A critical fault means the test cannot be passed, whatever the score. Your points are shown below.' : `Your score is ${r.score} out of 100. The pass mark is ${r.passMark}.`; }
  else if (r.state === 'invalid') { head = 'No result for this test'; sub = r.stateNote ?? 'The test could not be scored.'; }
  else { tone = 'warn'; head = 'Your result is not ready yet'; sub = 'Please check again later.'; }
  const colour = tone === 'ok' ? 'var(--teal-d)' : tone === 'bad' ? 'var(--coral)' : 'var(--ink)';
  return (
    <div className="card" style={{ marginBottom: 14, borderColor: colour, borderWidth: 2 }} role="status">
      <h1 style={{ fontSize: 28, color: colour }}>{head}</h1>
      <p style={{ marginTop: 6, fontSize: 17 }}>{sub}</p>
      {r.state === 'fail' && !r.failedByFault && <p className="note" style={{ marginTop: 6 }}></p>}
    </div>
  );
}

function FaultCard({ f, r, reload }: { f: CandidateFault; r: CandidateReport; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(false); const [text, setText] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const counted = f.status === 'confirmed';
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await candidateApi.appeal(f.id, text); setOpen(false); await reload(); }
    catch (x) { setErr(x instanceof Error ? x.message : 'Could not send'); }
    finally { setBusy(false); }
  };
  return (
    <article className="card" style={counted ? undefined : { opacity: 0.8 }} aria-label={`Fault ${f.id}: ${f.title}`}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
        <b style={{ fontSize: 17 }}>{f.title}</b>
        <span className={counted ? 'chip c' : 'chip t'}>{counted ? `−${f.points} points` : 'Not counted'}</span>
      </div>
      <div className="note">At {mmss(f.timeSec)} · {SEVERITY[f.severity]}</div>
      {!counted && <p style={{ marginTop: 6 }}><b>{f.status === 'overturned_override' ? 'Removed after review.' : 'Removed automatically.'}</b> {f.statusNote}</p>}
      <p style={{ marginTop: 8 }}><b>What was measured:</b> {f.measurement}. The limit is {f.limit.replace(/^limit\s*/i, '')}.</p>
      <p style={{ marginTop: 6 }}><b>How to improve:</b> {f.tip}</p>
      {counted && r.appealWindow.canAppeal && !open && <button onClick={() => setOpen(true)} style={{ marginTop: 10, minHeight: 48 }}>Ask for a review of this fault</button>}
      {open && (
        <form onSubmit={(e) => void submit(e)} className="form" style={{ marginTop: 10 }}>
          <label htmlFor={`t${f.id}`}>What do you think was wrong?</label>
          <textarea id={`t${f.id}`} value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={1000} required style={{ ...field, minHeight: 110 }} />
          <p className="note">{text.length}/1000. A blind reviewer will check the evidence from your test. One fault only; no edits after sending. Do not include your name or phone.</p>
          <p className="err" role="alert">{err}</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="pri" disabled={busy || text.trim().length < 15} style={{ minHeight: 48, flex: 1 }}>{busy ? 'Sending…' : 'Send request'}</button>
            <button type="button" onClick={() => setOpen(false)} style={{ minHeight: 48 }}>Cancel</button>
          </div>
        </form>)}
    </article>
  );
}

function YourData({ r, reload }: { r: CandidateReport; reload: () => Promise<void> }) {
  const [kind, setKind] = useState<string>(''); const [note, setNote] = useState(''); const [err, setErr] = useState(''); const [done, setDone] = useState(''); const [busy, setBusy] = useState(false);
  const send = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await candidateApi.request(kind, note); setDone('Your request was sent to the centre.'); setKind(''); setNote(''); await reload(); }
    catch (x) { setErr(x instanceof Error ? x.message : 'Could not send'); }
    finally { setBusy(false); }
  };
  return (
    <section className="card" style={{ marginBottom: 14 }} aria-labelledby="dh">
      <h2 id="dh">Your recording and data</h2>
      <p style={{ marginTop: 6 }}>Recorded by cameras and GPS. {r.consent?.check === 'ok' && r.consent.confirmedAt ? `You agreed on ${dateTimeOf(r.consent.confirmedAt)} (wording ${r.consent.wordingVersion}).` : r.consent?.check === 'simulated' ? 'This is sample data.' : 'No agreement record. Please tell the centre.'}</p>
      <p className="note" style={{ marginTop: 6 }}>You can request consent withdrawal, deletion or correction. The centre decides what it must retain.</p>
      {r.requests.length > 0 && <ul style={{ margin: '8px 0 0', paddingLeft: 20 }}>{r.requests.map((q) => <li key={q.id}>{KIND[q.kind]}: <b>{q.status === 'open' ? 'waiting for the centre' : 'answered by the centre'}</b> <span className="note">({dateTimeOf(q.createdAt)})</span></li>)}</ul>}
      <form onSubmit={(e) => void send(e)} className="form" style={{ marginTop: 12 }}>
        <label htmlFor="rk">I want to</label>
        <select id="rk" value={kind} onChange={(e) => { setKind(e.target.value); setDone(''); }} required style={field}>
          <option value="">Choose…</option>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {kind && <><label htmlFor="rn">Anything the centre should know (optional)</label><textarea id="rn" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} style={{ ...field, minHeight: 80 }} /></>}
        <p className="err" role="alert">{err}</p>{done && <p role="status" style={{ color: 'var(--teal-d)', fontWeight: 600 }}>{done}</p>}
        <button disabled={!kind || busy} style={{ minHeight: 48 }}>Send to the centre</button>
      </form>
    </section>
  );
}
