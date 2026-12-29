import { useState } from 'react';
import { api } from '../api';
import { Button, Panel } from '../design/primitives';
import { dateTimeOf } from '../format';
import { useLoad } from '../hooks';

/** Manager-only. Releasing a result gives the candidate a code; the code is shown here once and cannot be looked up again. */
export function CandidateAccessCard({ sessionId }: { sessionId: string }) {
  const status = useLoad(() => api.candidateAccess(sessionId), [sessionId]);
  const [issued, setIssued] = useState<{ code: string; expiresAt: string; appealUntil: string } | null>(null);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [copied, setCopied] = useState(false);
  const access = status.data?.access ?? null;
  const release = async () => {
    if (access && !window.confirm('This replaces the old code. The candidate will need the new one. Continue?')) return;
    setBusy(true); setErr('');
    try { setIssued(await api.releaseToCandidate(sessionId)); setCopied(false); status.reload(); } catch (e) { setErr(e instanceof Error ? e.message : 'Could not release'); }
    finally { setBusy(false); }
  };
  const link = `${window.location.origin}/candidate`;
  return (
    <Panel title="Candidate access">
      {issued ? (
        <div role="status" style={{ marginTop: 8 }}>
          <p className="muted">Give the candidate this code and the web address. <b>It is shown only once.</b></p>
          <div style={{ fontFamily: 'ui-monospace, monospace', fontSize: 22, letterSpacing: 2, fontWeight: 700, margin: '8px 0' }} aria-label="Access code">{issued.code}</div>
          <p className="muted">Address: {link}<br />Works until {dateTimeOf(issued.expiresAt)}. They can ask for a review until {dateTimeOf(issued.appealUntil)}. They also need the last digits of their ID.</p>
          <Button onClick={() => { void navigator.clipboard?.writeText(`${link}\nCode: ${issued.code}`).then(() => setCopied(true)); }}>{copied ? 'Copied' : 'Copy address and code'}</Button>
          {' '}<Button onClick={() => setIssued(null)}>Hide</Button>
        </div>
      ) : (
        <>
          {access ? <p className="muted" style={{ marginTop: 6 }}>Released {dateTimeOf(access.issuedAt)}. {access.lastLoginAt ? `Last opened ${dateTimeOf(access.lastLoginAt)}.` : 'Not opened yet.'}{access.locked ? ' Locked after wrong tries.' : ''} Review requests until {dateTimeOf(access.appealUntil)}.</p>
            : <p className="muted" style={{ marginTop: 6 }}>The candidate cannot see this result until you release it.</p>}
          <p style={{ color: 'var(--fx-crit)' }} role="alert">{err}</p>
          <Button variant="primary" disabled={busy || status.loading} onClick={() => void release()}>{access ? 'Issue a new code' : 'Release result to candidate'}</Button>
        </>)}
    </Panel>
  );
}
