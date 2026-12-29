import type { Fault } from '@fetena/shared';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { sampleAt, YardMap } from '../components/YardMap';
import { ComparisonGrid, EvidenceCard } from '../design/evidence';
import { SHORTCUTS } from '../design/logic';
import { EventTimeline, PlayerControls, useMasterClock, VideoTile, type PlayerEvent } from '../design/Player';
import { Button, CapabilityNotice, Panel, StateView, StatusBadge, type Tone } from '../design/primitives';
import { dateTimeOf } from '../format';
import { useLoad } from '../hooks';
import type { SessionDetail, Track } from '../types';
import { Load, ResultBadge, stageLabel } from './shared';

export type Tab = 'evidence' | 'scoring' | 'comparison';
const TABS: [Tab, string, string][] = [['evidence', 'Evidence', ''], ['scoring', 'Scoring', '/scoring'], ['comparison', 'Comparison and decision', '/comparison']];
const toneOf = (f: Fault): Tone => (f.status !== 'confirmed' ? 'neutral' : f.severity === 'minor' ? 'warn' : 'crit');

export function Workspace({ tab }: { tab: Tab }) {
  const { id = '' } = useParams();
  const state = useLoad(async () => {
    const d = await api.session(id);
    return { d, track: d.trackId ? await api.track(d.trackId) : null };
  }, [id]);
  return (
    <Load state={state}>{({ d, track }) => (
      <div className="stack-v">
        <div className="fx-row">
          <h1 className="mono">{d.session.id}</h1>
          <b>{d.session.candidateName ?? 'Candidate hidden'}</b>
          <span className="muted">{d.session.category} · {d.session.kit} · {dateTimeOf(d.session.startedAt)} · Rules <span className="mono">{d.rules.id} {d.rules.version}</span></span>
          <ResultBadge s={d.session} />
          {d.result && <><span className="mono">{d.result.total}/100</span><StatusBadge tone="provisional">System score, provisional</StatusBadge></>}
          {d.appeal && <Link to={`/appeals/${d.appeal.id}`}>Appeal: {stageLabel(d.appeal.stage)}</Link>}
          <Link to={`/sessions/${d.session.id}/report`} style={{ marginLeft: 'auto' }}>Candidate report</Link>
        </div>
        <nav className="tabs" aria-label="Session views">
          {TABS.map(([k, label, path]) => <Link key={k} to={`/preview/sessions/${d.session.id}${path}`} aria-current={k === tab ? 'page' : undefined}>{label}</Link>)}
        </nav>
        {tab === 'evidence' ? (d.telemetry && d.observations && track ? <Evidence key={d.session.id} d={d} track={track} /> : <StateView state="partial" detail={d.session.stateNote ?? 'This session has no replay data yet.'} />)
          : tab === 'scoring' ? <Scoring d={d} /> : <Comparison d={d} />}
      </div>
    )}</Load>
  );
}

function Evidence({ d, track }: { d: SessionDetail; track: Track }) {
  const tel = d.telemetry!, obs = d.observations!;
  const events: (PlayerEvent & { fault: Fault })[] = d.faults.map((f) => ({ id: f.id, timeSec: f.timeSec, title: f.title, tone: toneOf(f), fault: f }));
  const clock = useMasterClock((tel.samples.length - 1) * tel.dt, events);
  const cur = sampleAt(tel.samples, tel.dt, clock.time);
  const selected = events.find((e) => e.id === clock.selected)?.fault;
  const cameras = obs.integrity.cameras ?? [];
  return (
    <div className="cols-work">
      <Panel title="Synchronised evidence" actions={<span className="muted">Keyboard: {SHORTCUTS.map(([k]) => k).join(' · ')}</span>}>
        <div role="group" aria-label="Evidence player" tabIndex={0} onKeyDown={clock.onKeyDown} className="stack-v">
          <div className="stage">
            <YardMap track={track} samples={tel.samples} dt={tel.dt} t={clock.time} faults={d.faults} selectedId={clock.selected}
              onPin={(f) => { const e = events.find((x) => x.id === f.id); if (e) clock.select(e); }} />
            <div className="cams">
              {cameras.length === 0
                ? <VideoTile camera="Cameras" state="unavailable" detail="No camera list for this session" />
                : cameras.map((c) => <VideoTile key={c.name} camera={c.name} state={c.verified < c.total ? 'missing' : 'unavailable'} time={clock.time} detail={`${c.verified}/${c.total} segments verified`} />)}
            </div>
          </div>
          <EventTimeline clock={clock} events={events} phases={obs.phases} />
          <PlayerControls clock={clock} />
        </div>
      </Panel>
      <div className="stack-v">
        <Panel title={`Events (${events.length})`} flush>
          {events.length === 0 ? <div style={{ padding: 'var(--fx-s3)' }}><StateView state="empty" detail="The system detected no faults." /></div> : (
            <ul className="list">{events.map((e) => (
              <li key={e.id}><Button aria-pressed={clock.selected === e.id} onClick={() => clock.select(e)}>
                <StatusBadge tone={e.tone}>{e.fault.status === 'confirmed' ? e.fault.severity : 'removed'}</StatusBadge><span className="grow">{e.title}</span><span className="mono muted">−{e.fault.points}</span>
              </Button></li>
            ))}</ul>
          )}
        </Panel>
        <Panel title="Selected event">
          {selected ? <EvidenceCard onJump={() => clock.select(events.find((e) => e.id === selected.id)!)} e={{ ...selected, severity: toneOf(selected), severityLabel: selected.severity }} />
            : <span className="muted">Choose an event, or press ] for the next one.</span>}
        </Panel>
        <Panel title="At this moment">
          <dl className="kv" style={{ margin: 0 }}>
            <div><dt>Speed</dt><dd>{Math.abs(cur[4] ?? 0).toFixed(1)} km/h</dd></div>
            <div><dt>Heading</dt><dd>{Math.round((((cur[3] ?? 0) % 360) + 360) % 360)}°</dd></div>
            <div><dt>Acceleration</dt><dd>{(cur[5] ?? 0).toFixed(1)}</dd></div>
            <div><dt>RTK fixed</dt><dd>{obs.integrity.rtkFixedPct}%</dd></div>
          </dl>
        </Panel>
        <Panel title="Integrity">
          <div className="fx-row">
            <StatusBadge tone={obs.integrity.segmentsVerified === obs.integrity.segmentsTotal ? 'ok' : 'warn'}>Segments {obs.integrity.segmentsVerified}/{obs.integrity.segmentsTotal}</StatusBadge>
            <StatusBadge tone={obs.integrity.tamperEvents ? 'crit' : 'ok'}>Tamper events {obs.integrity.tamperEvents}</StatusBadge>
            <StatusBadge tone={obs.consent?.check === 'ok' ? 'ok' : 'neutral'}>Consent {obs.consent?.check ?? 'not recorded'}</StatusBadge>
          </div>
        </Panel>
      </div>
    </div>
  );
}

function Scoring({ d }: { d: SessionDetail }) {
  return (
    <Panel title="Your score sheet" flush>
      <div style={{ padding: 'var(--fx-s3)' }}><CapabilityNotice feature="Independent scoring" why="Needs an assessment model, API and assessor role. Nothing entered here would be saved, so inputs are disabled. Other assessors' scores will stay hidden until you submit." /></div>
      <div className="scroll" tabIndex={0} role="region" aria-label="Score sheet table">
        <table className="grid-t" aria-label="Score sheet">
          <thead><tr><th>Competency ({d.rules.id} {d.rules.version})</th><th className="fx-num">Maximum</th><th>Points deducted</th><th>Evidence time</th><th>Note</th></tr></thead>
          <tbody>
            {d.rules.domains.map((x) => (
              <tr key={x.id}>
                <td>{x.name}</td><td className="fx-num">{x.max}</td>
                <td><input className="fx-input" type="number" disabled aria-label={`Points deducted for ${x.name}`} style={{ width: 80 }} /></td>
                <td><Button disabled>Cite current time</Button></td>
                <td><input className="fx-input" disabled aria-label={`Note for ${x.name}`} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="fx-row" style={{ padding: 'var(--fx-s3)' }}><Button variant="primary" disabled>Submit and lock</Button></div>
    </Panel>
  );
}

function Comparison({ d }: { d: SessionDetail }) {
  const items = d.faults.map((f) => ({ id: String(f.id), label: f.title, system: f.status === 'confirmed' ? f.points : 0, assessors: [null, null] }));
  return (
    <div className="cols-work">
      <Panel title="System and assessors" flush>
        {items.length === 0 ? <div style={{ padding: 'var(--fx-s3)' }}><StateView state="empty" detail="No system events to compare." /></div>
          : <ComparisonGrid items={items} assessors={['Assessor A', 'Assessor B']} onlyDisagreements={false} />}
        <div style={{ padding: 'var(--fx-s3)' }}><CapabilityNotice feature="Assessor scores" why="No assessments exist yet, so every assessor column reads Not submitted." /></div>
      </Panel>
      <Panel title="Supervisor decision">
        <div className="stack-v">
          <CapabilityNotice feature="Adjudication" why="Needs the supervisor role and a decision endpoint. It will not overturn a fault: that stays in the appeal flow with two people." />
          <label className="stack-v">Reason (required, written to the audit log)<textarea disabled rows={3} /></label>
          <div className="fx-row"><Button disabled>Request more review</Button><Button variant="primary" disabled>Record decision</Button></div>
        </div>
      </Panel>
    </div>
  );
}
