import { useState } from 'react';
import { api } from '../api';
import { Async } from '../components/Common';
import { dateTimeOf } from '../format';
import { useLoad } from '../hooks';
import type { AuditVerification } from '../types';

export function AuditPage() {
  const state = useLoad(() => api.audit(), []);
  const [v, setV] = useState<AuditVerification | null>(null);
  const [busy, setBusy] = useState(false);
  const verify = async () => { setBusy(true); try { setV(await api.verifyAudit()); } finally { setBusy(false); } };
  return (
    <>
      <div className="vh"><h1>Audit log</h1><p>Every action is hash-chained. Verify the chain.</p></div>
      <div className="row" style={{ marginBottom: 12 }}>
        <button className="pri" onClick={() => void verify()} disabled={busy}>{busy ? 'Checking…' : 'Verify chain'}</button>
        <button onClick={state.reload}>Refresh</button>
        {v && <span role="status" className={`st ${v.ok ? 'ok' : 'bad'}`}>{v.ok ? `Chain intact · ${v.count} events` : `Broken at event ${v.brokenAtSeq}: ${v.reason}`}</span>}
      </div>
      <Async state={state}>
        {({ events }) => (
          <div className="card sc"><table className="stack">
            <thead><tr><th>#</th><th>Time</th><th>Who</th><th>Action</th><th>Entity</th><th>Hash</th></tr></thead>
            <tbody>{events.map((e) => (
              <tr key={e.seq}><td data-l="#">{e.seq}</td><td data-l="Time">{dateTimeOf(e.at)}</td><td data-l="Who">{e.actor_role ?? '—'}</td><td data-l="Action">{e.action}</td><td data-l="Entity">{e.entity}</td><td data-l="Hash"><code>{e.hash.slice(0, 10)}…</code></td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Async>
    </>
  );
}
