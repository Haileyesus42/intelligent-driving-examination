import type { Fault } from '@fetena/shared';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { EvidenceCard } from '../design/evidence';
import { SHORTCUTS, timecode } from '../design/logic';
import { EventTimeline, PlayerControls, useMasterClock, VideoTile, type PlayerEvent } from '../design/Player';
import { Button, CapabilityNotice, Panel, StatusBadge, type Tone } from '../design/primitives';
import { t } from '../design/strings';
import { dateTimeOf } from '../format';
import type { ConsentRecord, SessionDetail, Track } from '../types';
import { Cabin, Gauge } from './Widgets';
import { sampleAt, YardMap } from './YardMap';

const LIMIT = 20;
const toneOf = (f: Fault): Tone => (f.status !== 'confirmed' ? 'neutral' : f.severity === 'minor' ? 'warn' : 'crit');
const removedLabel = (f: Fault): string | undefined => (f.status === 'confirmed' ? undefined : t(f.status === 'overturned_auto' ? 'removedAuto' : 'removedOverride'));

/** The frame every case uses: events on the left, evidence in the middle, the decision on the right. */
export function CaseFrame({ head, events, evidence, decision }: { head: ReactNode; events?: ReactNode; evidence: ReactNode; decision?: ReactNode }) {
  return (
    <div className="stack-v">
      {head}
      <div className="case">
        {events && <div className="case-col case-events" role="region" aria-label={t('caseEvents')} tabIndex={0}>{events}</div>}
        <div className="case-col case-evidence" role="region" aria-label={t('caseEvidence')} tabIndex={0}>{evidence}</div>
        {decision && <div className="case-col case-decision" role="region" aria-label={t('caseDecision')} tabIndex={0}>{decision}</div>}
      </div>
    </div>
  );
}

/** Previous and next within the list the case was opened from. Nothing when it was opened directly. */
export function CaseNav() {
  const { pathname, state } = useLocation();
  const list = (state as { list?: string[] } | null)?.list;
  const at = list?.findIndex((h) => h.split(/[?#]/)[0] === pathname) ?? -1;
  if (!list || at < 0 || list.length < 2) return null;
  return (
    <nav className="fx-row" aria-label={t('caseNav')}>
      {at > 0 && <Link to={list[at - 1]!} state={{ list }}>‹ {t('previous')}</Link>}
      <span className="muted">{at + 1} / {list.length}</span>
      {at < list.length - 1 && <Link to={list[at + 1]!} state={{ list }}>{t('next')} ›</Link>}
    </nav>
  );
}

/** A scored test as a case. The caller supplies the header and the decision column. */
export function SessionCase({ d, track, head, decision, initialFault = null, zoomed = false }: {
  d: SessionDetail; track: Track; head: ReactNode; decision?: ReactNode; initialFault?: number | null; zoomed?: boolean;
}) {
  const tel = d.telemetry!, obs = d.observations!;
  const events: (PlayerEvent & { fault: Fault })[] = d.faults.map((f) => ({ id: f.id, timeSec: f.timeSec, title: f.title, tone: toneOf(f), fault: f }));
  const duration = (tel.samples.length - 1) * tel.dt;
  const clock = useMasterClock(duration, events);
  const [view, setView] = useState<'map' | 'cabin'>('map');
  const [zoom, setZoom] = useState(zoomed);
  const player = useRef<HTMLDivElement>(null);
  const cur = sampleAt(tel.samples, tel.dt, clock.time);
  const selected = events.find((e) => e.id === clock.selected);
  const cameras = obs.integrity.cameras ?? [];
  const gazeNow = [...obs.gaze].reverse().find((g) => g[0] <= clock.time)?.[1] ?? 'C';
  const phase = obs.phases.find(([a, b]) => clock.time >= a && clock.time < b)?.[2] ?? '—';
  const where = selected && sampleAt(tel.samples, tel.dt, selected.timeSec);
  // Focus follows the choice into the player, so Space and the arrow keys act on the evidence.
  const choose = (id: number) => { const e = events.find((x) => x.id === id); if (e) { clock.select(e); player.current?.focus(); } };

  useEffect(() => {
    const e = events.find((x) => x.id === initialFault);
    if (e) clock.select(e);
    // Only when the case opens: later choices belong to the person.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const faultList = (
    <Panel title={t('faults')} flush actions={<span className="muted">{t('faultsMeta', { n: d.faults.length, p: d.rules.passMark })}</span>}>
      {events.length === 0 ? <p className="muted q-empty">{t('noFaults')}</p> : (
        <ul className="list">{events.map((e) => (
          <li key={e.id} data-testid="fault"><Button aria-pressed={clock.selected === e.id} onClick={() => choose(e.id)}>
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
  );

  const evidence = (
    <>
      <Panel title={t('replay')} actions={
        <span className="fx-row" role="group" aria-label={t('viewGroup')}>
          <Button aria-pressed={view === 'map'} onClick={() => setView('map')}>{t('birdsEye')}</Button>
          <Button aria-pressed={view === 'cabin'} onClick={() => setView('cabin')}>{t('driver')}</Button>
          {view === 'map' && selected && <Button aria-pressed={zoom} onClick={() => setZoom(!zoom)}>{t('zoomFault')}</Button>}
        </span>}>
        <div ref={player} role="group" aria-label="Evidence player" tabIndex={0} onKeyDown={clock.onKeyDown} className="stack-v">
          <div className="fx-row mono muted"><span>{timecode(clock.time)}</span><span>{phase}</span></div>
          {view === 'map'
            ? <YardMap track={track} samples={tel.samples} dt={tel.dt} t={clock.time} faults={d.faults} selectedId={clock.selected} onPin={(f) => choose(f.id)}
                slim={zoom} focus={zoom && where ? { x: where[1]!, y: where[2]! } : undefined} />
            : <Cabin gaze={gazeNow} />}
          <PlayerControls clock={clock} />
          <EventTimeline clock={clock} events={events} phases={obs.phases} lanes={lanes} />
          <div className="fx-row" role="group" aria-label={t('stages')}>
            {obs.phases.map(([a, b, name]) => <Button key={name} aria-pressed={clock.time >= a && clock.time < b} onClick={() => { clock.setPlaying(false); clock.seek(a); }}>{name}</Button>)}
          </div>
          {cameras.length === 0
            ? <CapabilityNotice feature={t('video')} why={t('noVideoStored')} />
            : <div className="cams">{cameras.map((c) => <VideoTile key={c.name} camera={c.name} state={c.verified < c.total ? 'missing' : 'unavailable'} time={clock.time} detail={t('segments', { a: c.verified, b: c.total })} />)}</div>}
          <details className="muted"><summary>{t('shortcuts')}</summary>{SHORTCUTS.map(([k, v]) => `${k} ${v.toLowerCase()}`).join(' · ')}</details>
        </div>
      </Panel>
      <Panel title={selected ? t('evidenceFor', { n: selected.id }) : t('selectedFault')}>
        {!selected ? <span className="muted">{t('chooseFault')}</span> : (
          <EvidenceCard onJump={() => { clock.select(selected); player.current?.focus(); }} removed={removedLabel(selected.fault)} e={{ ...selected.fault, severity: selected.tone, severityLabel: selected.fault.severity }}>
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
      <details className="more">
        <summary>{t('details')}</summary>
        <div className="stack-v">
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
      </details>
    </>
  );

  return <CaseFrame head={head} events={faultList} evidence={evidence} decision={decision} />;
}

function IntegrityPanel({ obs }: { obs: NonNullable<SessionDetail['observations']> }) {
  const i = obs.integrity, c = obs.consent;
  const consentProblem = c && (c.check !== 'ok' || c.method !== 'candidate_on_tablet') && c.check !== 'simulated';
  // Mock sessions have figures for recordings and signatures that do not exist.
  const mock = c?.check === 'simulated' && (i.cameras?.length ?? 0) === 0;
  const figure = (a: number, b: number) => (mock ? t('simulatedFigure', { a, b }) : `${a}/${b}`);
  const rows: [string, string, boolean?][] = [
    [t('videoSegments'), figure(i.segmentsVerified, i.segmentsTotal), i.segmentsVerified < i.segmentsTotal],
    ...(i.cameras && i.cameras.length > 1 ? [[t('perCamera'), i.cameras.map((x) => `${x.name} ${x.verified}/${x.total}`).join(' · ')] as [string, string]] : []),
    ...(i.tamperDetail?.length ? [[t('tamperReported'), i.tamperDetail.map((x) => `${x.kind.replace(/_/g, ' ')} at ${Math.round(x.tSec)} s`).join(', '), true] as [string, string, boolean]] : []),
    [t('consent'), consentText(c), consentProblem],
    [t('signatures'), figure(i.signaturesValid, i.signaturesTotal), i.signaturesValid < i.signaturesTotal],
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
