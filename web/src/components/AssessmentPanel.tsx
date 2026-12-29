import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { Button, Panel, StatusBadge } from '../design/primitives';
import { t } from '../design/strings';
import { useLoad } from '../hooks';
import { Load } from './Load';

/** On the session page: who is scoring it independently. Managers assign and withdraw; auditors read. */
export function AssessmentPanel({ sessionId }: { sessionId: string }) {
  const { user } = useAuth();
  const manager = user?.role === 'manager';
  const state = useLoad(async () => {
    const [list, people] = await Promise.all([api.assessments(), manager ? api.assessors() : Promise.resolve({ users: [] })]);
    return { rows: list.assessments.filter((a) => a.sessionId === sessionId), people: people.users };
  }, [sessionId, manager]);
  const [picked, setPicked] = useState<string[]>([]);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await fn(); setPicked([]); setWithdrawing(null); setReason(''); state.reload(); }
    catch (e) { setError(e instanceof Error ? e.message : t('errorTitle')); }
    finally { setBusy(false); }
  };
  return (
    <Panel title={t('assessmentsPanel')} actions={<Link to={`/sessions/${sessionId}/comparison`}>{t('openComparison')}</Link>}>
      <Load state={state}>{({ rows, people }) => {
        const live = rows.filter((r) => r.status !== 'voided');
        const free = people.filter((p) => !live.some((r) => r.assessorName === p.name));
        return (
          <div className="stack-v">
            {rows.length === 0 && <span className="muted">{t('noneAssigned')}</span>}
            {rows.map((r) => (
              <div key={r.id} className="fx-row">
                <b>{r.assessorName}</b>
                <StatusBadge tone={r.status === 'submitted' ? 'ok' : r.status === 'draft' ? 'info' : 'neutral'}>{t(r.status)}</StatusBadge>
                {manager && r.status === 'draft' && withdrawing !== r.id && <Button onClick={() => { setWithdrawing(r.id); setReason(''); }}>{t('withdraw')}</Button>}
                {withdrawing === r.id && (
                  <>
                    <input className="fx-input" style={{ width: 340, maxWidth: '100%' }} aria-label={t('withdrawReason')} placeholder={t('withdrawReason')} value={reason} onChange={(e) => setReason(e.target.value)} />
                    <Button variant="danger" disabled={busy || reason.trim().length < 10} onClick={() => void run(() => api.voidAssessment(r.id, reason))}>{t('withdraw')}</Button>
                  </>
                )}
              </div>
            ))}
            {manager && free.length > 0 && (
              <div className="fx-row" role="group" aria-label={t('assign')}>
                {free.map((p) => (
                  <label key={p.id} className="fx-row"><input type="checkbox" checked={picked.includes(p.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))} />{p.name}</label>
                ))}
                <Button variant="primary" disabled={busy || picked.length === 0} onClick={() => void run(() => api.assign(sessionId, picked))}>{t('assign')}</Button>
              </div>
            )}
            {error && <span role="alert" style={{ color: 'var(--fx-crit)' }}>{error}</span>}
          </div>
        );
      }}</Load>
    </Panel>
  );
}
