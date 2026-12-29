import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { adjacentEvent, commandFor, markerRows, RATES, stepRate, timecode, FRAME_SEC } from './logic';
import { Button, Icon, StatusBadge, type Tone } from './primitives';
import { t as tr } from './strings';

export interface PlayerEvent { id: number; timeSec: number; title: string; tone: Tone }

/** The master clock. Every synchronised view reads `time`; only this hook moves it. */
export function useMasterClock(duration: number, events: readonly PlayerEvent[]) {
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [selected, setSelected] = useState<number | null>(null);
  const [loop, setLoop] = useState(false);
  const timeRef = useRef(0);
  timeRef.current = time;
  const sel = events.find((e) => e.id === selected);
  const window_ = loop && sel ? ([Math.max(0, sel.timeSec - 3), Math.min(duration, sel.timeSec + 3)] as const) : null;
  const from = window_?.[0], to = window_?.[1];

  const seek = useCallback((s: number) => setTime(Math.min(duration, Math.max(0, s))), [duration]);
  const select = useCallback((e: PlayerEvent) => { setSelected(e.id); setPlaying(false); setTime(Math.max(0, e.timeSec - 2)); }, []);

  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now();
    const step = (now: number) => {
      let next = timeRef.current + ((now - last) / 1000) * rate;
      last = now;
      if (from !== undefined && to !== undefined && (next > to || next < from)) next = from;
      if (next >= duration) { setTime(duration); setPlaying(false); return; }
      timeRef.current = next;
      setTime(next);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, rate, duration, from, to]);

  const toggle = () => { if (!playing && time >= duration) seek(0); setPlaying(!playing); };
  const jump = (dir: 1 | -1) => {
    const at = adjacentEvent(events.map((e) => e.timeSec), sel && Math.abs(time - (sel.timeSec - 2)) < 0.1 ? sel.timeSec : time, dir);
    const e = events.find((x) => x.timeSec === at);
    if (e) select(e);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (e.ctrlKey || e.metaKey || e.altKey || el.closest('select, input, textarea')) return;
    const c = commandFor(e.key);
    if (!c || (c.type === 'toggle' && el.closest('button'))) return;
    e.preventDefault();
    if (c.type === 'toggle') toggle();
    else if (c.type === 'seekBy') { if (Math.abs(c.sec) === FRAME_SEC) setPlaying(false); seek(time + c.sec); }
    else if (c.type === 'event') jump(c.dir);
    else if (c.type === 'rate') setRate(stepRate(rate, c.dir));
    else setLoop(!loop);
  };

  return { time, playing, rate, selected, loop, duration, seek, select, toggle, jump, setRate, setLoop, setPlaying, onKeyDown };
}
export type Clock = ReturnType<typeof useMasterClock>;

export function PlayerControls({ clock }: { clock: Clock }) {
  return (
    <div className="player" role="toolbar" aria-label="Playback">
      <Button onClick={() => clock.jump(-1)} aria-label="Previous event">[ <Icon name="back" /></Button>
      <Button onClick={() => { clock.setPlaying(false); clock.seek(clock.time - FRAME_SEC); }} aria-label="Back one frame">−1f</Button>
      <Button variant="primary" onClick={clock.toggle}><Icon name={clock.playing ? 'pause' : 'play'} />{tr(clock.playing ? 'pause' : 'play')}</Button>
      <Button onClick={() => { clock.setPlaying(false); clock.seek(clock.time + FRAME_SEC); }} aria-label="Forward one frame">+1f</Button>
      <Button onClick={() => clock.jump(1)} aria-label="Next event"><Icon name="fwd" /> ]</Button>
      <Button aria-pressed={clock.loop} disabled={clock.selected === null} onClick={() => clock.setLoop(!clock.loop)}><Icon name="loop" />Loop event</Button>
      <select className="fx-input" aria-label="Playback speed" value={clock.rate} onChange={(e) => clock.setRate(Number(e.target.value))}>
        {RATES.map((r) => <option key={r} value={r}>{r}×</option>)}
      </select>
      <span className="mono fx-clock">{timecode(clock.time)}</span><span className="mono muted">/ {timecode(clock.duration)}</span>
    </div>
  );
}

export function EventTimeline({ clock, events, phases }: { clock: Clock; events: readonly PlayerEvent[]; phases: [number, number, string][] }) {
  const pct = (s: number) => `${(s / clock.duration) * 100}%`;
  const rows = markerRows(events.map((e) => e.timeSec), clock.duration * 0.05);
  const head = <span className="fx-head" style={{ left: pct(clock.time) }} />;
  return (
    <div className="timeline">
      <span className="muted">Phase</span>
      <div className="lane">{phases.map(([a, b, name]) => <span key={name} className="phase" style={{ left: pct(a), width: pct(b - a) }}>{name}</span>)}{head}</div>
      <span className="muted">Events</span>
      <div className="lane" style={{ height: 24 * (Math.max(0, ...rows) + 1) }}>
        {events.map((e, i) => (
          <button type="button" key={e.id} className="fx-ev" data-tone={e.tone} style={{ left: pct(e.timeSec), top: 24 * rows[i]! }} aria-pressed={clock.selected === e.id}
            aria-label={`Event ${e.id} at ${timecode(e.timeSec)}: ${e.title}`} onClick={() => clock.select(e)}>{e.id}</button>
        ))}
        {head}
      </div>
      <span className="muted">Position</span>
      <input type="range" min={0} max={clock.duration} step={0.1} value={clock.time} aria-label="Position in the test" aria-valuetext={timecode(clock.time)}
        onChange={(e) => { clock.setPlaying(false); clock.seek(Number(e.target.value)); }} />
    </div>
  );
}

export type VideoState = 'unavailable' | 'simulated' | 'buffering' | 'offline' | 'missing';
const VIDEO: Record<VideoState, { badge: Tone; label: 'noVideo' | 'simulated' | 'buffering' | 'cameraOffline' | 'missingSegment' }> = {
  unavailable: { badge: 'neutral', label: 'noVideo' }, simulated: { badge: 'provisional', label: 'simulated' },
  buffering: { badge: 'info', label: 'buffering' }, offline: { badge: 'crit', label: 'cameraOffline' }, missing: { badge: 'warn', label: 'missingSegment' },
};
/** A camera slot. It has no "live" or "playing" state until the backend can deliver media. */
export function VideoTile({ camera, state, time, detail }: { camera: string; state: VideoState; time?: number; detail?: string }) {
  const v = VIDEO[state];
  return (
    <figure className="video" data-state={state} style={{ margin: 0 }} aria-label={`${camera}: ${tr(v.label)}`}>
      <div className="top"><b>{camera}</b>{time !== undefined && <span className="mono">{timecode(time)}</span>}</div>
      <div className="fx-msg"><StatusBadge tone={v.badge}>{tr(v.label)}</StatusBadge>{detail && <span>{detail}</span>}</div>
    </figure>
  );
}
