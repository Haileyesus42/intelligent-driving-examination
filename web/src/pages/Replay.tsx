import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { AssessmentPanel } from '../components/AssessmentPanel';
import { ResultBadge } from '../components/Badges';
import { CandidateAccessCard } from '../components/CandidateAccess';
import { CaseNav, SessionCase } from '../components/Case';
import { Load } from '../components/Load';
import { StateView, StatusBadge } from '../design/primitives';
import { t } from '../design/strings';
import { dateTimeOf, STAGE_LABEL } from '../format';
import { useLoad } from '../hooks';
import type { SessionDetail, Track } from '../types';

export function ReplayPage() {
  const { id = '' } = useParams();
  // Keyed, so one test's evidence is never on screen under another's number.
  return <Review key={id} id={id} />;
}

function Review({ id }: { id: string }) {
  const state = useLoad(async () => {
    const d = await api.session(id);
    return { d, track: d.trackId ? await api.track(d.trackId) : null };
  }, [id]);
  return <Load state={state}>{({ d, track }) => <SessionView d={d} track={track} />}</Load>;
}

function SessionView({ d, track }: { d: SessionDetail; track: Track | null }) {
  const s = d.session;
  const { user } = useAuth();
  const [params] = useSearchParams();
  const manager = user?.role === 'manager';
  const panels = (
    <>
      {(manager || user?.role === 'auditor') && d.result && <AssessmentPanel sessionId={s.id} />}
      {manager && s.state !== 'scoring' && <CandidateAccessCard sessionId={s.id} />}
    </>
  );
  if (!d.telemetry || !d.observations || !track || !d.result) {
    return (
      <div className="stack-v">
        <Header d={d} />
        <StateView state="partial" title={t(s.state === 'invalid' ? 'invalidTitle' : 'scoringTitle')} detail={s.state === 'invalid' ? s.stateNote ?? t('invalidBody') : t('scoringBody')} />
        {panels}
      </div>
    );
  }
  const fault = Number(params.get('fault')) || null;
  return (
    <SessionCase d={d} track={track} head={<Header d={d} />} initialFault={fault}
      decision={manager || user?.role === 'auditor' ? panels : undefined} />
  );
}

function Header({ d }: { d: SessionDetail }) {
  const s = d.session;
  return (
    <div className="fx-row">
      <h1 className="mono">{s.id}</h1>
      <b>{s.candidateName ?? t('candidateHidden')}</b>
      <span className="muted">{s.category} · {s.kit}{s.centre ? ` · ${s.centre}` : ''} · {dateTimeOf(s.startedAt)} · {t('rules')} <span className="mono">{d.rules.id} {d.rules.version}</span></span>
      <span data-testid="verdict"><ResultBadge s={s} /></span>
      {d.result && (
        <>
          <span className="mono" data-testid="score">{d.result.total}/100</span>
          <span className="muted">{t('passMark', { n: d.rules.passMark })}{s.firstScore !== null && s.firstScore !== s.score ? ` · ${t('firstResult', { n: s.firstScore })}` : ''}</span>
          <StatusBadge tone="provisional">{t('scoreProvisional')}</StatusBadge>
        </>
      )}
      {d.appeal && <Link to={`/appeals/${d.appeal.id}`}>{t('appealState', { stage: STAGE_LABEL[d.appeal.stage] ?? d.appeal.stage })}</Link>}
      <span className="fx-row" style={{ marginLeft: 'auto' }}>
        <CaseNav />
        {s.state !== 'scoring' && s.state !== 'invalid' && <Link to={`/sessions/${s.id}/report`}>{t('report')}</Link>}
      </span>
    </div>
  );
}
