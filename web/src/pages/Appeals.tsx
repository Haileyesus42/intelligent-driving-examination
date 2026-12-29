import { MIN_ARGUMENT_LENGTH, REASON_CODES, REASON_LABELS, scoreSession, type AppealAction, type ReasonCode } from '@fetena/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { CaseNav, SessionCase } from '../components/Case';
import { Load } from '../components/Load';
import { Button, Panel, StatusBadge } from '../design/primitives';
import { t } from '../design/strings';
import { dateTimeOf, STAGE_LABEL } from '../format';
import { useLoad } from '../hooks';
import type { AppealDetail, SessionDetail, Track } from '../types';

export function AppealPage() {
  const { id = '' } = useParams();
  // Keyed, so one appeal's evidence is never on screen under another's number.
  return <Appeal key={id} id={id} />;
}

function Appeal({ id }: { id: string }) {
  const state = useLoad(async () => {
    const a = await api.appeal(id);
    const d = await api.session(a.appeal.sessionId);
    return { a, d, track: d.trackId ? await api.track(d.trackId) : null };
  }, [id]);
  return <Load state={state}>{(x) => <AppealCase {...x} reload={state.reload} />}</Load>;
}

function AppealCase({ a, d, track, reload }: { a: AppealDetail; d: SessionDetail; track: Track | null; reload: () => void }) {
  const { appeal, fault } = a;
  const head = (
    <div className="fx-row">
      <h1>{t('appealTitle', { id: appeal.id })}</h1>
      <Link to={`/sessions/${appeal.sessionId}`}>{t('sessionLink', { id: appeal.sessionId })}</Link>
      <span className="muted">{t('faultRef', { n: fault.id })}: {fault.title}</span>
      <StatusBadge tone={a.allowedActions.length > 0 ? 'warn' : 'neutral'}>{STAGE_LABEL[appeal.stage]}</StatusBadge>
      {d.session.candidateName === null && <StatusBadge tone="info">{t('blindReview')}</StatusBadge>}
      <span style={{ marginLeft: 'auto' }}><CaseNav /></span>
    </div>
  );
  const decision = <Decision a={a} d={d} reload={reload} />;
  if (!d.telemetry || !d.observations || !track || !d.result) return <div className="stack-v">{head}{decision}</div>;
  return <SessionCase d={d} track={track} head={head} decision={decision} initialFault={fault.id} zoomed />;
}

/** What the action does, said before it is done. */
function effectOf(action: AppealAction, a: AppealDetail, d: SessionDetail): string {
  const from = d.result?.total;
  const without = d.result ? scoreSession(d.rules, d.faults.map((f) => (f.id === a.fault.id ? { ...f, status: 'overturned_override' as const } : f))).total : undefined;
  const v = { n: a.fault.id, from: from ?? '—', to: without ?? '—' };
  switch (action.type) {
    case 'uphold': return t('effectUphold', v);
    case 'propose': return t('effectPropose', v);
    case 'withdraw': return t('effectWithdraw', v);
    case 'escalate': return t('effectEscalate', v);
    case 'second_decide': return t(action.decision === 'approve' ? 'effectApprove' : 'effectReject', v);
  }
}

function Decision({ a, d, reload }: { a: AppealDetail; d: SessionDetail; reload: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<AppealAction | null>(null);
  const [reason, setReason] = useState<ReasonCode>('measurement');
  const [cite, setCite] = useState('');
  const [text, setText] = useState('');
  const confirm = useRef<HTMLDivElement>(null);
  const can = (x: string) => (a.allowedActions as string[]).includes(x);
  const { appeal, fault } = a;

  useEffect(() => { if (pending) confirm.current?.focus(); }, [pending]);

  const send = async (action: AppealAction) => {
    setBusy(true); setError('');
    try { await api.appealAction(appeal.id, action); setText(''); setCite(''); setPending(null); reload(); }
    catch (e) { setError(e instanceof Error ? e.message : t('errorTitle')); setPending(null); }
    finally { setBusy(false); }
  };
  const propose = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim().length < MIN_ARGUMENT_LENGTH) { setError(t('argumentShort', { n: MIN_ARGUMENT_LENGTH })); return; }
    setError('');
    setPending({ type: 'propose', reasonCode: reason, cite, text });
  };
  const confirmBox = pending && (
    <div ref={confirm} tabIndex={-1} className="confirm stack-v" role="group" aria-label={t('confirmTitle')}>
      <b>{t('confirmTitle')}</b>
      <span>{effectOf(pending, a, d)}</span>
      <div className="fx-row">
        <Button variant="primary" disabled={busy} onClick={() => void send(pending)}>{t('confirm')}</Button>
        <Button disabled={busy} onClick={() => setPending(null)}>{t('cancel')}</Button>
      </div>
    </div>
  );
  const secondStage = appeal.stage === 'escalated' || appeal.stage === 'approved' || appeal.stage === 'rejected';

  return (
    <>
      <Panel title={t('statement')}>
        {a.candidateStatements.length === 0 ? <span className="muted">{t('noStatement')}</span>
          : a.candidateStatements.map((s) => <p className="quote" key={s.faultId}>{t('faultRef', { n: s.faultId })}: “{s.text}”</p>)}
      </Panel>

      <Panel title={t('reviewerPanel')} actions={a.reviewerName && <span className="muted">{a.reviewerName}</span>}>
        <div className="stack-v">
          {fault.toleranceCm !== undefined && <span className="muted">{t('tolerance', { n: fault.toleranceCm })}</span>}
          {appeal.override && (
            <>
              <div className="msg me"><small>{t('proposes', { who: a.reviewerName ?? '', reason: REASON_LABELS[appeal.override.reasonCode] })}</small>{appeal.override.text}<br /><span className="muted">{t('cited', { what: appeal.override.cite })}</span></div>
              <div className="msg ai"><small>{t('challenge')}</small>{appeal.override.objection}</div>
            </>
          )}
          {can('uphold') && !pending && (
            <form className="stack-v" onSubmit={propose}>
              <span className="muted">{t('reviewHelp')}</span>
              <label className="stack-v">{t('reason')}<select className="fx-input" value={reason} onChange={(e) => setReason(e.target.value as ReasonCode)}>{REASON_CODES.map((c) => <option key={c} value={c}>{REASON_LABELS[c]}</option>)}</select></label>
              <label className="stack-v">{t('citeLabel')}<input id="ct" className="fx-input" value={cite} onChange={(e) => setCite(e.target.value)} required maxLength={120} placeholder={t('citeHint')} /></label>
              <label className="stack-v">{t('argument', { n: MIN_ARGUMENT_LENGTH })}<textarea id="tx" rows={4} value={text} onChange={(e) => setText(e.target.value)} required maxLength={2000} /></label>
              <div className="fx-row"><button type="submit" className="fx-btn" data-variant="primary" disabled={busy}>{t('propose')}</button><Button disabled={busy} onClick={() => setPending({ type: 'uphold' })}>{t('uphold')}</Button></div>
            </form>
          )}
          {can('withdraw') && !pending && (
            <div className="fx-row">
              <Button variant="primary" disabled={busy} onClick={() => setPending({ type: 'escalate' })}>{t('escalate')}</Button>
              <Button disabled={busy} onClick={() => setPending({ type: 'withdraw' })}>{t('withdrawOverride')}</Button>
            </div>
          )}
          {!secondStage && confirmBox}
          {appeal.stage === 'review' && !can('uphold') && <span className="muted">{t('waitingReviewer')}</span>}
          {appeal.stage === 'upheld' && <span className="muted">{t('upheld')}</span>}
          {error && <span role="alert" style={{ color: 'var(--fx-crit)' }}>{error}</span>}
        </div>
      </Panel>

      {secondStage && (
        <Panel title={t('secondPanel')} actions={a.secondReviewerName && <span className="muted">{a.secondReviewerName}</span>}>
          <div className="stack-v">
            {can('approve') ? (
              <>
                <span className="muted">{t('secondHelp')}</span>
                {!pending && (
                  <div className="fx-row">
                    <Button variant="primary" disabled={busy} onClick={() => setPending({ type: 'second_decide', decision: 'approve' })}>{t('approve')}</Button>
                    <Button disabled={busy} onClick={() => setPending({ type: 'second_decide', decision: 'reject' })}>{t('reject')}</Button>
                  </div>
                )}
                {confirmBox}
              </>
            ) : <span className="muted">{t(appeal.stage === 'escalated' ? 'waitingSecond' : appeal.stage === 'approved' ? 'approved' : 'rejected')}</span>}
          </div>
        </Panel>
      )}

      {a.reanalysis.length > 0 && (
        <Panel title={t('reanalysis')}>
          {a.reanalysis.map((r) => <p key={r.faultId}><StatusBadge tone="neutral">{t('faultRef', { n: r.faultId })}: {t(r.outcome === 'overturned' ? 'overturned' : 'upheldWord')}</StatusBadge><br />{r.text}</p>)}
        </Panel>
      )}

      <Panel title={t('history')}>
        <ul className="history">{a.events.map((e, i) => <li key={i}><time className="muted" dateTime={e.at}>{dateTimeOf(e.at)}</time><span>{e.text}</span></li>)}</ul>
      </Panel>
    </>
  );
}
