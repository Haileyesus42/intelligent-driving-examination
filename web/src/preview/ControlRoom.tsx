import { Link } from 'react-router-dom';
import { api } from '../api';
import { CapabilityNotice, Panel, StateView, StatusBadge, type Tone } from '../design/primitives';
import { dateTimeOf, STAGE_LABEL } from '../format';
import { useLoad } from '../hooks';
import type { AppealListItem, Device, SessionSummary } from '../types';
import { isOpenStage } from '../components/Badges';
import { Load } from '../components/Load';
import { SessionTable } from '../pages/Sessions';

interface Action { key: string; tone: Tone; kind: string; text: string; to?: string }

/** Built in the browser from what the API already returns. The server has no alert or queue endpoint. */
function actions(sessions: SessionSummary[], appeals: AppealListItem[], devices: Device[]): Action[] {
  return [
    ...appeals.filter((a) => isOpenStage(a.stage)).map((a) => ({ key: a.id, tone: 'warn' as const, kind: 'Appeal', text: `${a.session.id} · ${STAGE_LABEL[a.stage]}`, to: `/appeals/${a.id}` })),
    ...sessions.filter((s) => s.state === 'invalid' || s.state === 'scoring').map((s) => ({ key: s.id, tone: s.state === 'invalid' ? ('crit' as const) : ('info' as const), kind: s.state === 'invalid' ? 'Invalid' : 'Scoring', text: `${s.id} · ${s.stateNote ?? s.kit}`, to: `/preview/sessions/${s.id}` })),
    ...devices.filter((d) => d.status === 'active' && (!d.health || d.health.camerasUp < d.health.camerasTotal || d.health.queued > 0))
      .map((d) => ({ key: d.id, tone: 'warn' as const, kind: 'Kit', text: `${d.kit} · ${!d.health ? 'no health report' : d.health.camerasUp < d.health.camerasTotal ? `${d.health.camerasUp}/${d.health.camerasTotal} cameras` : `${d.health.queued} waiting to upload`}` })),
  ];
}

export function ControlRoom({ oversee }: { oversee: boolean }) {
  const state = useLoad(async () => {
    const [s, a, d] = await Promise.all([api.sessions(), api.appeals(), oversee ? api.devices() : Promise.resolve({ devices: [] })]);
    return { sessions: s.sessions, appeals: a.appeals, devices: d.devices };
  }, [oversee]);
  return (
    <div className="stack-v">
      <h1>Control room</h1>
      <Load state={state}>{({ sessions, appeals, devices }) => {
        const todo = actions(sessions, appeals, devices);
        return (
          <div className="cols-room">
            <Panel title={`Needs action (${todo.length})`} flush>
              {todo.length === 0 ? <div style={{ padding: 'var(--fx-s3)' }}><StateView state="empty" detail="Nothing is waiting." /></div> : (
                <ul className="list">
                  {todo.map((x) => {
                    const body = <><StatusBadge tone={x.tone}>{x.kind}</StatusBadge><span className="grow">{x.text}</span></>;
                    return <li key={x.key}>{x.to ? <Link to={x.to}>{body}</Link> : <span>{body}</span>}</li>;
                  })}
                </ul>
              )}
            </Panel>
            <Panel title="Recent sessions" flush actions={<Link to="/preview/sessions">All sessions</Link>}><SessionTable base="/preview/sessions" brief rows={sessions.slice(0, 12)} /></Panel>
            <div className="stack-v">
              <Panel title="Live now"><CapabilityNotice feature="Live sessions" why="The server does not receive the state of a test in progress." /></Panel>
              {oversee && (
                <Panel title="Kits" flush>
                  {devices.length === 0 ? <div style={{ padding: 'var(--fx-s3)' }}><StateView state="empty" detail="No kits are registered." /></div> : (
                    <ul className="list">{devices.map((d) => <li key={d.id}><span><b className="mono">{d.kit}</b><span className="grow muted">{d.lastSeenAt ? `Seen ${dateTimeOf(d.lastSeenAt)}` : 'Never seen'}</span><StatusBadge tone={d.status !== 'active' ? 'neutral' : d.health ? 'ok' : 'warn'}>{d.status !== 'active' ? 'Revoked' : d.health ? 'Reporting' : 'No report'}</StatusBadge></span></li>)}</ul>
                  )}
                </Panel>
              )}
            </div>
          </div>
        );
      }}</Load>
    </div>
  );
}
