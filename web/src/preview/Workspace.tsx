import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { Load } from '../components/Load';
import { ComparisonGrid } from '../design/evidence';
import { Button, CapabilityNotice, Panel, StateView } from '../design/primitives';
import { useLoad } from '../hooks';
import { Evidence, Header } from '../pages/Replay';
import type { SessionDetail } from '../types';

export type Tab = 'evidence' | 'scoring' | 'comparison';
const TABS: [Tab, string, string][] = [['evidence', 'Evidence', ''], ['scoring', 'Scoring', '/scoring'], ['comparison', 'Comparison and decision', '/comparison']];

export function Workspace({ tab }: { tab: Tab }) {
  const { id = '' } = useParams();
  const state = useLoad(async () => {
    const d = await api.session(id);
    return { d, track: d.trackId ? await api.track(d.trackId) : null };
  }, [id]);
  return (
    <Load state={state}>{({ d, track }) => (
      <div className="stack-v">
        <Header d={d} />
        <nav className="tabs" aria-label="Session views">
          {TABS.map(([k, label, path]) => <Link key={k} to={`/preview/sessions/${d.session.id}${path}`} aria-current={k === tab ? 'page' : undefined}>{label}</Link>)}
        </nav>
        {tab === 'evidence' ? (d.telemetry && d.observations && track && d.result ? <Evidence key={d.session.id} d={d} track={track} /> : <StateView state="partial" detail={d.session.stateNote ?? 'This session has no replay data yet.'} />)
          : tab === 'scoring' ? <Scoring d={d} /> : <Comparison d={d} />}
      </div>
    )}</Load>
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
