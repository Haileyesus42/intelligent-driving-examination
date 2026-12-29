import type { Fault } from '@fetena/shared';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { AssessmentPanel } from '../components/AssessmentPanel';
import { ResultBadge } from '../components/Badges';
import { CandidateAccessCard } from '../components/CandidateAccess';
import { Load } from '../components/Load';
import { Cabin, Gauge } from '../components/Widgets';
import { sampleAt, YardMap } from '../components/YardMap';
import { EvidenceCard } from '../design/evidence';
import { SHORTCUTS, timecode } from '../design/logic';
import { EventTimeline, PlayerControls, useMasterClock, VideoTile, type PlayerEvent } from '../design/Player';
import { Button, Panel, StateView, StatusBadge, type Tone } from '../design/primitives';
import { t } from '../design/strings';
import { dateTimeOf, STAGE_LABEL } from '../format';
import { useLoad } from '../hooks';
import type { ConsentRecord, SessionDetail, Track } from '../types';

const LIMIT = 20;
const toneOf = (f: Fault): Tone => (f.status !== 'confirmed' ? 'neutral' : f.severity === 'minor' ? 'warn' : 'crit');
const removedLabel = (f: Fault): string | undefined => (f.status === 'confirmed' ? undefined : t(f.status === 'overturned_auto' ? 'removedAuto' : 'removedOverride'));

export function ReplayPage() {
  const { id = '' } = useParams();
  const state = useLoad(async () => {
    const d = await api.session(id);
    return { d, track: d.trackId ? await api.track(d.trackId) : null };
  }, [id]);
  return <Load state={state}>{({ d, track }) => <SessionView key={d.session.id} d={d} track={track} />}</Load>;
}

function SessionView({ d, track }: { d: SessionDetail; track: Track | null }) {
  const s = d.session;
  const { user } = useAuth();
  return (
    <div className="stack-v">
      <Header d={d} />
      {!d.telemetry || !d.observations || !track || !d.result
        ? <StateView state="partial" title={t(s.state === 'invalid' ? 'invalidTitle' : 'scoringTitle')} detail={s.state === 'invalid' ? s.stateNote ?? t('invalidBody') : t('scoringBody')} />
        : <Evidence d={d} track={track} />}
      {(user?.role === 'manager' || user?.role === 'auditor') && d.result && <AssessmentPanel sessionId={s.id} />}
      {user?.role === 'manager' && s.state !== 'scoring' && <CandidateAccessCard sessionId={s.id} />}
    </div>
  );
}

export function Header({ d }: { d: SessionDetail }) {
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
      {s.state !== 'scoring' && s.state !== 'invalid' && <Link to={`/sessions/${s.id}/report`} style={{ marginLeft: 'auto' }}>{t('report')}</Link>}
    </div>
  );
}

export function Evidence({ d, track }: { d: SessionDetail; track: Track }) {
  const tel = d.telemetry!, obs = d.observations!;
  const events: (PlayerEvent & { fault: Fault })[] = d.faults.map((f) => ({ id: f.id, timeSec: f.timeSec, title: f.title, tone: toneOf(f), fault: f }));
  const duration = (tel.samples.length - 1) * tel.dt;
  const clock = useMasterClock(duration, events, 4);
  const [view, setView] = useState<'map' | 'cabin'>('map');
  const cur = sampleAt(tel.samples, tel.dt, clock.time);
  const selected = events.find((e) => e.id === clock.selected);
  const cameras = obs.integrity.cameras ?? [];
  const gazeNow = [...obs.gaze].reverse().find((g) => g[0] <= clock.time)?.[1] ?? 'C';
  const phase = obs.phases.find(([a, b]) => clock.time >= a && clock.time < b)?.[2] ?? '—';
  const select = (id: number) => { const e = events.find((x) => x.id === id); if (e) clock.select(e); };

  const at = (s: number) => ({ left: `${(s / duration) * 100}%` });
  const speed = tel.samples.filter((_, i) => i % 4 === 0).map((s) => `${s[0]},${50 - (Math.min(40, Math.abs(s[4]!)) / 40) * 50}`).join(' ');
  const lanes = [
    { label: t('laneGaze'), content: obs.gaze.map(([s, , re], i) => <span key={i} className="tick" data-re={!!re} style={at(s)} />) },
    { label: t('laneIdentity'), content: obs.identity.map(([s], i) => <span key={i} className="mark-dot" style={at(s)} />) },
    { label: t('laneSpeed'), content: (
      <svg className="speed" viewBox={`0 0 ${duration} 50`} preserveAspectRatio="none" aria-hidden="true">
        <line x1="0" x2={duration} y1={50 - (LIMIT / 40) * 50} y2={50 - (LIMIT / 40) * 50} stroke="var(--fx-crit)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        <polyline points={speed} fill="none" stroke="var(--fx-accent)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      </svg>
    ) },
  ];

  return (
    <div className="cols-work">
      <div className="stack-v">
        <Panel title={t('replay')} actions={
          <span className="fx-row" role="group" aria-label={t('viewGroup')}>
            <Button aria-pressed={view === 'map'} onClick={() => setView('map')}>{t('birdsEye')}</Button>
            <Button aria-pressed={view === 'cabin'} onClick={() => setView('cabin')}>{t('driver')}</Button>
          </span>}>
          <div role="group" aria-label="Evidence player" tabIndex={0} onKeyDown={clock.onKeyDown} className="stack-v">
            <div className="stage">
              <div>
                <div className="fx-row mono muted"><span>{timecode(clock.time)}</span><span>{phase}</span></div>
                {view === 'map'
                  ? <YardMap track={track} samples={tel.samples} dt={tel.dt} t={clock.time} faults={d.faults} selectedId={clock.selected} onPin={(f) => select(f.id)} />
                  : <Cabin gaze={gazeNow} />}
              </div>
              <div className="cams">
                {cameras.length === 0
                  ? <VideoTile camera="Cameras" state="unavailable" detail={t('noCameraList')} />
                  : cameras.map((c) => <VideoTile key={c.name} camera={c.name} state={c.verified < c.total ? 'missing' : 'unavailable'} time={clock.time} detail={t('segments', { a: c.verified, b: c.total })} />)}
              </div>
            </div>
            <EventTimeline clock={clock} events={events} phases={obs.phases} lanes={lanes} />
            <PlayerControls clock={clock} />
            <p className="muted">Keyboard: {SHORTCUTS.map(([k, v]) => `${k} ${v.toLowerCase()}`).join(' · ')}</p>
          </div>
        </Panel>
        <Panel title={t('vehicle')}>
          <div className="tel">
            <Gauge speed={cur[4]!} limit={LIMIT} />
            <div className="tl2"><span>{t('heading')}</span><b>{Math.round(((cur[3]! % 360) + 360) % 360)}°</b></div>
            <div className="tl2"><span>{t('direction')}</span><b>{t(cur[4]! < -0.5 ? 'reversing' : cur[4]! > 0.5 ? 'forward' : 'stopped')}</b></div>
            <div className="tl2"><span>{t('acceleration')}</span><b>{Math.abs(cur[5]!).toFixed(2)} g</b></div>
            <div className="tl2"><span>{t('position')}</span><b>{cur[1]!.toFixed(0)}, {cur[2]!.toFixed(0)} m</b></div>
          </div>
        </Panel>
        <IntegrityPanel obs={obs} />
      </div>

      <div className="stack-v">
        <Panel title={t('faults')} flush actions={<span className="muted">{t('faultsMeta', { n: d.faults.length, p: d.rules.passMark })}</span>}>
          {events.length === 0 ? <p className="muted" style={{ padding: 'var(--fx-s3)' }}>{t('noFaults')}</p> : (
            <ul className="list">{events.map((e) => (
              <li key={e.id} data-testid="fault"><Button aria-pressed={clock.selected === e.id} onClick={() => clock.select(e)}>
                <StatusBadge tone={e.tone}>{e.id} {e.fault.severity}</StatusBadge>
                <span className="grow">{e.title}<small>{timecode(e.timeSec)} · {e.fault.measurement} · {e.fault.limit}</small>
                  {removedLabel(e.fault) && <small>{removedLabel(e.fault)}</small>}
                  {e.fault.status === 'confirmed' && d.appeal?.faultId === e.id && <small>{t('underAppeal')}</small>}
                </span>
                <span className="mono">{e.fault.status === 'confirmed' ? `−${e.fault.points}` : '0'}</span>
              </Button></li>
            ))}</ul>
          )}
        </Panel>
        <Panel title={selected ? t('evidenceFor', { n: selected.id }) : 'Selected fault'}>
          {!selected ? <span className="muted">{t('chooseFault')}</span> : (
            <EvidenceCard onJump={() => clock.select(selected)} removed={removedLabel(selected.fault)} e={{ ...selected.fault, severity: selected.tone, severityLabel: selected.fault.severity }}>
              <div className="scroll" tabIndex={0} role="region" aria-label={t('evidenceFor', { n: selected.id })}>
                <table className="grid-t">
                  <thead><tr><th>{t('source')}</th><th className="fx-num">{t('value')}</th><th>{t('quality')}</th><th>{t('used')}</th></tr></thead>
                  <tbody>{selected.fault.measurements.map((m) => (
                    <tr key={m.source}><td data-l={t('source')}>{m.source}</td><td data-l={t('value')} className="fx-num">{m.valueCm !== undefined ? `${m.valueCm} cm` : '—'}</td><td data-l={t('quality')}>{m.quality}</td><td data-l={t('used')}>{t(m.used ? 'yes' : 'no')}</td></tr>
                  ))}</tbody>
                </table>
              </div>
              {selected.fault.statusNote && <p className="muted">{selected.fault.statusNote}</p>}
            </EvidenceCard>
          )}
        </Panel>
        <Panel title={t('competency')}>
          <div className="bars">
            {d.result!.byDomain.map((b) => (
              <div className="bar" key={b.id}>
                <span>{b.name}</span>
                <span className="tr"><span className={`fi ${b.earned / b.max < 0.5 ? 'c' : b.earned < b.max ? 'o' : ''}`} style={{ width: `${(b.earned / b.max) * 100}%` }} /></span>
                <em>{b.earned}/{b.max}</em>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function IntegrityPanel({ obs }: { obs: NonNullable<SessionDetail['observations']> }) {
  const i = obs.integrity, c = obs.consent;
  const consentProblem = c && (c.check !== 'ok' || c.method !== 'candidate_on_tablet') && c.check !== 'simulated';
  const rows: [string, string, boolean?][] = [
    [t('videoSegments'), `${i.segmentsVerified}/${i.segmentsTotal}`, i.segmentsVerified < i.segmentsTotal],
    ...(i.cameras && i.cameras.length > 1 ? [[t('perCamera'), i.cameras.map((x) => `${x.name} ${x.verified}/${x.total}`).join(' · ')] as [string, string]] : []),
    ...(i.tamperDetail?.length ? [[t('tamperReported'), i.tamperDetail.map((x) => `${x.kind.replace(/_/g, ' ')} at ${Math.round(x.tSec)} s`).join(', '), true] as [string, string, boolean]] : []),
    [t('consent'), consentText(c), consentProblem],
    [t('signatures'), `${i.signaturesValid}/${i.signaturesTotal}`, i.signaturesValid < i.signaturesTotal],
    [t('rtk'), `${i.rtkFixedPct}%`],
    [t('tamperEvents'), String(i.tamperEvents), i.tamperEvents > 0],
  ];
  return (
    <Panel title={t('integrity')}>
      <dl className="kv" data-testid="integrity" style={{ margin: 0 }}>
        {rows.map(([k, v, bad]) => <div key={k}><dt>{k}</dt><dd>{bad && <StatusBadge tone="warn">Check</StatusBadge>} {v}</dd></div>)}
      </dl>
      <p className="muted">{t('clockNote', { ms: i.clockOffsetMs, c: i.calibration })}</p>
    </Panel>
  );
}

function consentText(c: ConsentRecord | undefined): string {
  if (!c || c.check === 'missing') return 'None recorded';
  const when = c.confirmedAt ? dateTimeOf(c.confirmedAt) : '';
  if (c.check === 'simulated') return 'Simulated (mock data)';
  if (c.check === 'timing') return `Recorded ${when}, but the time does not fit the test`;
  const by = c.method === 'candidate_on_tablet' ? 'Candidate confirmed on the tablet' : 'Operator attested (candidate did not confirm)';
  return `${by}, ${when}, wording ${c.wordingVersion}${c.operatorId ? `, operator ${c.operatorId}` : ''}`;
}
