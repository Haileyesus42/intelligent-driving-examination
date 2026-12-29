import { useState } from 'react';
import './tokens.css';
import './components.css';
import { AppShell, ConnectionState } from './AppShell';
import { DataTable, type Column } from './DataTable';
import { AuditRow, ComparisonGrid, EvidenceCard, type Evidence } from './evidence';
import { SHORTCUTS } from './logic';
import { EventTimeline, PlayerControls, useMasterClock, VideoTile, type PlayerEvent } from './Player';
import { Button, CapabilityNotice, Panel, StateView, StatusBadge, type ViewState } from './primitives';
import { useOnline } from './useOnline';

/* Everything below is invented sample data for showing components. Nothing here calls the API. */
interface Row { id: string; time: string; category: string; kit: string; score: number | null; result: 'Pass' | 'Fail' | 'Invalid' }
const ROWS: Row[] = [
  { id: 'SAMPLE-01', time: '09:48', category: 'Light truck', kit: 'K-03', score: null, result: 'Invalid' },
  { id: 'SAMPLE-02', time: '09:31', category: 'Private car', kit: 'K-07', score: 84, result: 'Pass' },
  { id: 'SAMPLE-03', time: '09:14', category: 'Private car', kit: 'K-02', score: 61, result: 'Fail' },
  { id: 'SAMPLE-04', time: '08:57', category: 'Bus', kit: 'K-04', score: 78, result: 'Pass' },
];
const TONE = { Pass: 'ok', Fail: 'crit', Invalid: 'neutral' } as const;
const COLUMNS: Column<Row>[] = [
  { key: 'id', label: 'Session', value: (r) => r.id, render: (r) => <span className="mono">{r.id}</span> },
  { key: 'time', label: 'Start', value: (r) => r.time, render: (r) => <span className="mono">{r.time}</span> },
  { key: 'category', label: 'Category', value: (r) => r.category },
  { key: 'kit', label: 'Kit', value: (r) => r.kit },
  { key: 'score', label: 'Score', value: (r) => r.score, numeric: true },
  { key: 'result', label: 'Result', value: (r) => r.result, render: (r) => <StatusBadge tone={TONE[r.result]}>{r.result}</StatusBadge> },
];
const EVIDENCE: (Evidence & PlayerEvent)[] = [
  { id: 1, ruleId: 'SLOPE_ROLLBACK', title: 'Rolled back on the slope start', timeSec: 41, severity: 'warn', tone: 'warn', severityLabel: 'Minor', measurement: '42 cm back', limit: 'limit 30 cm', source: 'RTK GPS', confidence: 0.97, points: 3 },
  { id: 2, ruleId: 'YARD_SPEED', title: 'Too fast on the straight', timeSec: 60, severity: 'warn', tone: 'warn', severityLabel: 'Minor', measurement: '26 km/h for 6 s', limit: 'limit 20 km/h', source: 'RTK GPS + OBD', confidence: 0.99, points: 3 },
  { id: 3, ruleId: 'SCURVE_BOUNDARY', title: 'Wheel crossed the S-curve boundary', timeSec: 251, severity: 'crit', tone: 'crit', severityLabel: 'Serious', measurement: '18 cm over', limit: 'tolerance 0 cm', source: 'RTK GPS + track map', confidence: 0.96, points: 10 },
];
const PHASES: [number, number, string][] = [[0, 56, 'Slope start'], [56, 146, 'Straight'], [146, 214, 'Bay'], [214, 264, 'S-curve'], [264, 345, 'Parking']];
const STATES: ViewState[] = ['loading', 'empty', 'error', 'offline', 'denied', 'partial'];
const COLOURS = ['bg', 'surface', 'raised', 'selected', 'line-strong', 'text', 'muted', 'accent', 'ok', 'warn', 'crit', 'info', 'neutral', 'ev-provisional'];

export default function Gallery() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [density, setDensity] = useState<'compact' | 'comfortable'>('compact');
  const [onlyDiff, setOnlyDiff] = useState(false);
  const online = useOnline();
  const clock = useMasterClock(345, EVIDENCE);
  const current = EVIDENCE.find((e) => e.id === clock.selected) ?? EVIDENCE[0]!;

  return (
    <div className="fx" data-theme={theme} data-density={density}>
      <main className="gallery">
        <div className="c12 fx-row">
          <h1 style={{ marginRight: 'auto' }}>Fetena design system</h1>
          <StatusBadge tone="provisional">Sample data only</StatusBadge>
          <ConnectionState online={online} />
          <Button aria-pressed={theme === 'light'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>Light theme</Button>
          <Button aria-pressed={density === 'comfortable'} onClick={() => setDensity(density === 'compact' ? 'comfortable' : 'compact')}>Comfortable density</Button>
        </div>

        <Panel title="App shell" className="c12">
          <AppShell
            nav={[{ label: 'Control room', href: '#control', icon: 'info', current: true }, { label: 'Sessions', href: '#sessions', icon: 'neutral' }, { label: 'Live', href: '#live', icon: 'video' }, { label: 'Reviews', href: '#reviews', icon: 'ok' }, { label: 'Audit', href: '#audit', icon: 'lock' }]}
            status={<><b>Pilot yard 1</b><ConnectionState online={online} /><StatusBadge tone="provisional">Mock data</StatusBadge><StatusBadge tone="neutral">Live state not available</StatusBadge><span className="muted">Rules <span className="mono">ET-PRACTICAL-B 2027.1</span></span></>}
          >
            <CapabilityNotice feature="Action queue" why="The server does not yet report items that need action." />
          </AppShell>
        </Panel>

        <Panel title="Synchronised evidence player" className="c8" actions={<span className="muted">Click here, then use the keyboard</span>}>
          <div onKeyDown={clock.onKeyDown} tabIndex={0} role="group" aria-label="Evidence player" style={{ display: 'grid', gap: 'var(--fx-s2)' }}>
            <div className="tiles">
              <VideoTile camera="Front" state="unavailable" time={clock.time} detail="Server cannot serve video yet" />
              <VideoTile camera="Left" state="simulated" time={clock.time} />
              <VideoTile camera="Right" state="missing" time={clock.time} />
              <VideoTile camera="Rear" state="buffering" time={clock.time} />
              <VideoTile camera="Cabin" state="offline" time={clock.time} />
            </div>
            <EventTimeline clock={clock} events={EVIDENCE} phases={PHASES} />
            <PlayerControls clock={clock} />
            <dl className="fx-row muted" style={{ margin: 0 }}>{SHORTCUTS.map(([k, v]) => <div key={k} className="fx-row"><dt><kbd className="mono">{k}</kbd></dt><dd style={{ margin: 0 }}>{v}</dd></div>)}</dl>
          </div>
        </Panel>
        <Panel title="Evidence card" className="c4"><EvidenceCard e={current} onJump={() => clock.select(current)} /></Panel>

        <Panel title="Data table" className="c6" flush><DataTable label="Sample sessions" rows={ROWS} columns={COLUMNS} rowKey={(r) => r.id} /></Panel>
        <Panel title="Score comparison" className="c6" flush actions={<Button aria-pressed={onlyDiff} onClick={() => setOnlyDiff(!onlyDiff)}>Disagreements only</Button>}>
          <ComparisonGrid onlyDisagreements={onlyDiff} assessors={['Assessor A', 'Assessor B']} items={[
            { id: 'a', label: 'Slope rollback', system: 3, assessors: [3, 3] },
            { id: 'b', label: 'Yard speed', system: 3, assessors: [3, 0] },
            { id: 'c', label: 'S-curve boundary', system: 10, assessors: [5, null] },
          ]} />
          <div style={{ padding: 'var(--fx-s3)' }}><CapabilityNotice feature="Independent assessment" why="No model or API exists yet. This grid shows the planned layout with sample values." /></div>
        </Panel>

        <Panel title="Audit rows" className="c12" flush>
          <div role="list">
            <AuditRow at="2026-12-29T09:48:02Z" actor="dev-sample" action="ingest.session" entity="session:SAMPLE-01" />
            <AuditRow at="2026-12-29T10:02:41Z" actor="reviewer-sample" action="appeal.propose" entity="appeal:SAMPLE" />
          </div>
        </Panel>

        <Panel title="States" className="c12"><div className="tiles">{STATES.map((s) => <div key={s}><h3 className="mono muted">{s}</h3><StateView state={s} detail={s === 'partial' ? 'Two of five cameras have no data.' : undefined} onRetry={s === 'error' ? () => undefined : undefined} /></div>)}</div></Panel>

        <Panel title="Status and controls" className="c6">
          <div className="fx-row">{(['ok', 'warn', 'crit', 'info', 'neutral', 'provisional'] as const).map((tone) => <StatusBadge key={tone} tone={tone}>{tone}</StatusBadge>)}</div>
          <div className="fx-row" style={{ marginTop: 'var(--fx-s3)' }}><Button>Default</Button><Button variant="primary">Primary</Button><Button variant="danger">Danger</Button><Button aria-pressed="true">Pressed</Button><Button disabled>Disabled</Button></div>
        </Panel>
        <Panel title="Colour tokens" className="c6"><div className="tiles" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(90px,1fr))' }}>{COLOURS.map((c) => <div key={c} className="swatch"><i style={{ background: `var(--fx-${c})` }} /><span className="mono">{c}</span></div>)}</div></Panel>
      </main>
    </div>
  );
}
