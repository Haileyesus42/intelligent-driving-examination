import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Async, Empty } from '../components/Common';
import { dateTimeOf } from '../format';
import { useLoad, useScrollToHash } from '../hooks';

const KIND: Record<string, string> = { withdraw_consent: 'Withdraw consent', delete_data: 'Delete recording and data', correct_details: 'Correct details' };

export function RequestsPage() {
  const state = useLoad(() => api.candidateRequests(), []);
  useScrollToHash(!!state.data);
  return (
    <>
      <div className="vh"><h1>Candidate requests</h1><p>Candidate data and consent requests. Nothing is deleted automatically.</p></div>
      <Async state={state}>
        {({ requests }) => requests.length === 0 ? <Empty title="No requests">Candidates can send requests from their result page.</Empty> : (
          <div style={{ display: 'grid', gap: 12 }}>{requests.map((r) => <Row key={r.id} r={r} reload={state.reload} />)}</div>
        )}
      </Async>
    </>
  );
}

function Row({ r, reload }: { r: import('../types').CandidateRequestRow; reload: () => void }) {
  const { user } = useAuth();
  const [note, setNote] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const close = async () => { setBusy(true); setErr(''); try { await api.closeCandidateRequest(r.id, note); reload(); } catch (e) { setErr(e instanceof Error ? e.message : 'Could not close'); } finally { setBusy(false); } };
  return (
    <div className="card" id={`r${r.id}`}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <b>{KIND[r.kind] ?? r.kind}</b><span className={`st ${r.status === 'open' ? 'warn' : 'ok'}`}>{r.status === 'open' ? 'Open' : 'Done'}</span>
      </div>
      <div className="note">{r.candidateName} · {r.sessionId} · {r.centre} · {dateTimeOf(r.createdAt)}</div>
      {r.note && <p style={{ marginTop: 8, whiteSpace: 'pre-wrap' }}>{r.note}</p>}
      {r.status === 'open' && user?.role !== 'manager' ? <p className="note" style={{ marginTop: 8 }}>Only the centre manager can record this.</p> : r.status === 'open' ? (
        <div className="form" style={{ marginTop: 10 }}>
          <label htmlFor={`n${r.id}`}>What was done (the candidate is not shown this text yet)</label>
          <textarea id={`n${r.id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} style={{ width: '100%', fontSize: 16, padding: 10, border: '1px solid var(--rule)', borderRadius: 10, background: 'var(--surf)', color: 'var(--ink)' }} />
          <p className="err" role="alert">{err}</p>
          <button className="pri" disabled={busy || note.trim().length < 5} onClick={() => void close()}>Record as done</button>
        </div>
      ) : <p className="note" style={{ marginTop: 8 }}>Done {r.handledAt ? dateTimeOf(r.handledAt) : ''}: {r.handledNote}</p>}
    </div>
  );
}
