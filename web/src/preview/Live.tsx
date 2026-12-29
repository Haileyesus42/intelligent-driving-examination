import { CapabilityNotice, Panel, StatusBadge } from '../design/primitives';
import { VideoTile } from '../design/Player';

const CAMERAS = ['Left side, front', 'Front', 'Right side, front', 'Left side, rear', 'Rear', 'Right side, rear'];

export function Live() {
  return (
    <div className="stack-v">
      <div className="fx-row">
        <h1>Live monitoring</h1>
        <StatusBadge tone="provisional">Simulated feed</StatusBadge>
      </div>
      <CapabilityNotice feature="Live test state and video" why="The server receives a test only after it finishes. This is the planned layout; no session, telemetry or recording state is shown." />
      <div className="cols-live">
        <div className="wall">{CAMERAS.map((c) => <VideoTile key={c} camera={c} state="simulated" />)}</div>
        <div className="stack-v">
          <Panel title="Telemetry">
            <dl className="kv" style={{ margin: 0 }}>{['Speed', 'Phase', 'Heading', 'RTK'].map((k) => <div key={k}><dt>{k}</dt><dd className="muted">—</dd></div>)}</dl>
          </Panel>
          <Panel title="Recording and integrity">
            <div className="fx-row"><StatusBadge tone="neutral">Recording state unknown</StatusBadge><StatusBadge tone="neutral">Integrity unknown</StatusBadge></div>
          </Panel>
          <Panel title="Live events"><span className="muted">No events.</span></Panel>
        </div>
      </div>
    </div>
  );
}
