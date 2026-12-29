import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Load } from '../components/Load';
import { Button, Panel, StateView, StatusBadge } from '../design/primitives';
import { t } from '../design/strings';
import { dateTimeOf } from '../format';
import { useLoad, useScrollToHash } from '../hooks';
import type { CandidateRequestRow } from '../types';

const KIND = { withdraw_consent: 'kindWithdraw', delete_data: 'kindDelete', correct_details: 'kindCorrect' } as const;
const kindOf = (kind: string) => (kind in KIND ? t(KIND[kind as keyof typeof KIND]) : kind);

export function RequestsPage() {
  const state = useLoad(() => api.candidateRequests(), []);
  useScrollToHash(!!state.data);
  return (
    <div className="stack-v">
      <div><h1>{t('requestsTitle')}</h1><p className="muted">{t('requestsNote')}</p></div>
      <Load state={state}>
        {({ requests }) => requests.length === 0 ? <StateView state="empty" title={t('noRequests')} detail={t('noRequestsWhy')} />
          : <>{requests.map((r) => <Request key={r.id} r={r} reload={state.reload} />)}</>}
      </Load>
    </div>
  );
}

function Request({ r, reload }: { r: CandidateRequestRow; reload: () => void }) {
  const { user } = useAuth();
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const open = r.status === 'open';
  const close = async () => {
    setBusy(true); setError('');
    try { await api.closeCandidateRequest(r.id, note); reload(); }
    catch (e) { setError(e instanceof Error ? e.message : t('errorTitle')); }
    finally { setBusy(false); }
  };
  return (
    <div id={`r${r.id}`}>
      <Panel title={kindOf(r.kind)} actions={<StatusBadge tone={open ? 'warn' : 'neutral'}>{t(open ? 'open' : 'done')}</StatusBadge>}>
        <div className="stack-v">
          <span className="muted">{r.candidateName} · <span className="mono">{r.sessionId}</span> · {r.centre} · {dateTimeOf(r.createdAt)}</span>
          {r.note && <p className="quote">{r.note}</p>}
          {!open ? <span className="muted">{t('doneOn', { when: r.handledAt ? dateTimeOf(r.handledAt) : '' })} {r.handledNote}</span>
            : user?.role !== 'manager' ? <span className="muted">{t('managerOnly')}</span>
            : (
              <>
                <label className="stack-v">{t('whatWasDone')}<textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
                {error && <span role="alert" style={{ color: 'var(--fx-crit)' }}>{error}</span>}
                <div className="fx-row"><Button variant="primary" disabled={busy || note.trim().length < 5} onClick={() => void close()}>{t('recordDone')}</Button></div>
              </>
            )}
        </div>
      </Panel>
    </div>
  );
}
