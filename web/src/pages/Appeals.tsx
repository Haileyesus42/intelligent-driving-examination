import { REASON_CODES, REASON_LABELS, type AppealAction, type ReasonCode } from '@fetena/shared';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { Async, Empty } from '../components/Common';
import { STAGE_LABEL, mmss, timeOf } from '../format';
import { useLoad } from '../hooks';
import type { AppealDetail } from '../types';

export function AppealsPage() {
  const state = useLoad(() => api.appeals(), []);
  const nav = useNavigate();
  return (
    <>
      <div className="vh"><h1>Appeals</h1><p>Automatic re-analysis, then blind review.</p></div>
      <Async state={state}>
        {({ appeals }) => appeals.length === 0 ? <Empty title="No appeals">Nothing needs your attention.</Empty> : (
          <div className="card sc">
            <table className="stack">
              <thead><tr><th>Appeal</th><th>Session</th><th>Fault</th><th>Status</th></tr></thead>
              <tbody>{appeals.map((a) => (
                <tr key={a.id} className="open" onClick={() => nav(`/appeals/${a.id}`)}>
                  <td data-l="Appeal"><Link to={`/appeals/${a.id}`} onClick={(e) => e.stopPropagation()}><b>{a.id}</b></Link></td>
                  <td data-l="Session">{a.session.id} {a.session.candidateName && <span className="note">· {a.session.candidateName}</span>}</td>
                  <td data-l="Fault">#{a.faultId}</td>
                  <td data-l="Status"><span className="st warn">{STAGE_LABEL[a.stage]}</span></td>
                </tr>))}
              </tbody>
            </table>
          </div>
        )}
      </Async>
    </>
  );
}

export function AppealPage() {
  const { id = '' } = useParams();
  const state = useLoad(() => api.appeal(id), [id]);
  return <Async state={state}>{(d) => <AppealView d={d} reload={state.reload} />}</Async>;
}

function AppealView({ d, reload }: { d: AppealDetail; reload: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState<ReasonCode>('measurement');
  const [cite, setCite] = useState('');
  const [text, setText] = useState('');
  const can = (a: string) => (d.allowedActions as string[]).includes(a);
  const { appeal, fault } = d;

  const send = async (action: AppealAction) => {
    setBusy(true); setError('');
    try { await api.appealAction(appeal.id, action); setText(''); reload(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
    finally { setBusy(false); }
  };
  const propose = (e: FormEvent) => { e.preventDefault(); void send({ type: 'propose', reasonCode: reason, cite, text }); };
  const done = ['upheld', 'rejected', 'approved'].includes(appeal.stage);

  return (
    <>
      <div className="vh">
        <h1>Appeal {appeal.id}</h1>
        <p><Link to={`/sessions/${appeal.sessionId}`}>Session {appeal.sessionId}</Link> · fault {fault.id}: {fault.title} · <span className="st warn">{STAGE_LABEL[appeal.stage]}</span></p>
      </div>
      <div className="steps">
        <div className="step"><span className="no">1</span><div className="card">
          <h2>Candidate's statement</h2>
          {d.candidateStatements.map((s) => <p className="quote" key={s.faultId}>Fault {s.faultId}: “{s.text}”</p>)}
        </div></div>
        <div className="step"><span className="no">2</span><div className="card">
          <h2>Automatic re-analysis</h2>
          {d.reanalysis.map((r) => <p key={r.faultId} style={{ marginTop: 8 }}><span className={`chip ${r.outcome === 'overturned' ? 't' : 'a'}`}>Fault {r.faultId}: {r.outcome === 'overturned' ? 'overturned' : 'upheld'}</span><br />{r.text}</p>)}
        </div></div>
        <div className="step"><span className="no">3</span><div className="card">
          <h2>Evidence for fault {fault.id}</h2>
          <p className="note">{fault.measurement} · {fault.limit} · {mmss(fault.timeSec)}</p>
          <div className="sc"><table><thead><tr><th>Source</th><th className="r">Value</th><th>Quality</th><th>Used</th></tr></thead>
            <tbody>{fault.measurements.map((m) => <tr key={m.source}><td>{m.source}</td><td className="r">{m.valueCm !== undefined ? `${m.valueCm} cm` : '—'}</td><td>{m.quality}</td><td>{m.used ? 'Yes' : 'No'}</td></tr>)}</tbody></table></div>
          {fault.toleranceCm !== undefined && <p className="note" style={{ marginTop: 6 }}>Rule tolerance: {fault.toleranceCm} cm.</p>}
        </div></div>

        <div className="step"><span className={`no ${appeal.stage === 'review' && !can('uphold') ? 'wait' : ''}`}>4</span><div className="card">
          <h2>Reviewer {d.reviewerName && <span className="note">· {d.reviewerName}</span>}</h2>
          {appeal.override && (
            <>
              <div className="msg me"><small>{d.reviewerName} proposes an override · {REASON_LABELS[appeal.override.reasonCode]}</small>{appeal.override.text}<br /><span className="note">Evidence cited: {appeal.override.cite}</span></div>
              <div className="msg ai"><small>AI challenger (cannot decide, only objects)</small>{appeal.override.objection}</div>
            </>
          )}
          {can('uphold') && (
            <form className="form" onSubmit={propose}>
              <p className="note">Uphold, or propose an override with reason and evidence. A second reviewer must approve.</p>
              <div><label htmlFor="rc">Reason</label><select id="rc" value={reason} onChange={(e) => setReason(e.target.value as ReasonCode)}>{REASON_CODES.map((c) => <option key={c} value={c}>{REASON_LABELS[c]}</option>)}</select></div>
              <div><label htmlFor="ct">Evidence you are citing</label><input id="ct" value={cite} onChange={(e) => setCite(e.target.value)} required maxLength={120} placeholder="e.g. Right camera, 4:11" style={{ width: '100%', minHeight: 44, fontSize: 16, padding: '10px 12px', border: '1px solid var(--rule)', borderRadius: 10, background: 'var(--surf)', color: 'inherit' }} /></div>
              <div><label htmlFor="tx">Your argument (at least 15 characters)</label><textarea id="tx" rows={3} value={text} onChange={(e) => setText(e.target.value)} required maxLength={2000} /></div>
              <div className="row"><button className="pri" disabled={busy}>Propose override</button><button type="button" className="warn" disabled={busy} onClick={() => void send({ type: 'uphold' })}>Uphold fault</button></div>
            </form>
          )}
          {can('withdraw') && (
            <div className="row">
              <button disabled={busy} onClick={() => void send({ type: 'escalate' })}>Escalate to second reviewer</button>
              <button className="warn" disabled={busy} onClick={() => void send({ type: 'withdraw' })}>Withdraw override</button>
            </div>
          )}
          {appeal.stage === 'review' && !can('uphold') && <p className="note">Waiting for the assigned reviewer.</p>}
          <p className="err" role="alert">{error}</p>
        </div></div>

        {(appeal.stage === 'escalated' || appeal.stage === 'approved' || appeal.stage === 'rejected') && (
          <div className="step"><span className={`no ${appeal.stage === 'escalated' && !can('approve') ? 'wait' : ''}`}>5</span><div className="card">
            <h2>Second reviewer {d.secondReviewerName && <span className="note">· {d.secondReviewerName}</span>}</h2>
            {can('approve') ? (
              <>
                <p className="note">Blind review. Approve only if the evidence supports the override.</p>
                <div className="row"><button className="pri" disabled={busy} onClick={() => void send({ type: 'second_decide', decision: 'approve' })}>Approve override</button>
                  <button className="warn" disabled={busy} onClick={() => void send({ type: 'second_decide', decision: 'reject' })}>Reject override</button></div>
              </>
            ) : <p className="note">{appeal.stage === 'escalated' ? 'Waiting for the second reviewer; override not in effect.' : appeal.stage === 'approved' ? 'Approved. The fault was removed and the score recalculated.' : 'Rejected. The fault stands.'}</p>}
          </div></div>
        )}
        {done && appeal.stage === 'upheld' && <p className="note">Fault upheld.</p>}

        <div className="card"><h2>History</h2>
          <ul className="log">{d.events.map((e, i) => <li key={i}><time>{timeOf(e.at)}</time>{e.text}</li>)}</ul></div>
      </div>
    </>
  );
}
