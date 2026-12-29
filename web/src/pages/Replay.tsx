import { CandidateAccessCard } from '../components/CandidateAccess';
import { useAuth } from '../auth';
import type { Fault } from '@fetena/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { Async, Empty } from '../components/Common';
import { sampleAt, YardMap } from '../components/YardMap';
import { Timeline } from '../components/Timeline';
import { Cabin, Gauge, Ring } from '../components/Widgets';
import { STAGE_LABEL, STATE_LABEL, dateTimeOf, faultClass, mmss, mmssd } from '../format';
import { useLoad } from '../hooks';
import type { SessionDetail, Track } from '../types';

const LIMIT = 20;

export function ReplayPage() {
  const { id = '' } = useParams();
  const state = useLoad(async () => {
    const d = await api.session(id);
    const track = d.trackId ? await api.track(d.trackId) : null;
    return { d, track };
  }, [id]);
  return <Async state={state}>{({ d, track }) => <Replay d={d} track={track} />}</Async>;
}

function Replay({ d, track }: { d: SessionDetail; track: Track | null }) {
  const s = d.session;
  const { user } = useAuth();
  const release = user?.role === 'manager' && s.state !== 'scoring' ? <div style={{ margin: '14px 0' }}><CandidateAccessCard sessionId={s.id} /></div> : null;
  if (!d.telemetry || !d.observations || !track || !d.result) {
    return (
      <>
        <Header d={d} />
        {release}
        <Empty title={s.state === 'invalid' ? 'No replay: this test was invalid' : 'Scoring in progress'}>
          {s.state === 'invalid' ? s.stateNote ?? 'The evidence was not complete enough to score.' : 'Evidence is still being processed. Refresh in a moment.'}
        </Empty>
      </>
    );
  }
  return <><ReplayBody d={d} track={track} tel={d.telemetry} obs={d.observations} result={d.result} />{release}</>;
}

function Header({ d }: { d: SessionDetail }) {
  const s = d.session;
  const initials = (s.candidateName ?? '??').split(' ').map((w) => w[0]).join('').slice(0, 2);
  return (
    <div className="hd">
      <div className="av" aria-hidden="true">{initials}</div>
      <div className="who">
        <h1>{s.candidateName ?? 'Candidate hidden'} <span className="note">· {s.id}</span></h1>
        <div className="chips">
          <span className="tag">Category <b>{s.category}</b></span>
          <span className="tag">Kit <b>{s.kit}</b></span>
          <span className="tag">Rules <b>{d.rules.id} {d.rules.version}</b></span>
          {s.centre && <span className="tag">Centre <b>{s.centre}</b></span>}
        </div>
      </div>
      <div className="verd">
        {d.result && <Ring value={d.result.total} pass={d.result.passed} size={92} />}
        <div>
          <div className={`t ${s.state === 'pass' ? 'pass' : s.state === 'fail' ? 'fail' : ''}`}>{STATE_LABEL[s.state]}</div>
          <div className="s">{d.result ? `Pass mark ${d.rules.passMark}${s.firstScore !== null && s.firstScore !== s.score ? ` · first result ${s.firstScore}` : ''}` : s.stateNote}</div>
          {s.state !== 'scoring' && s.state !== 'invalid' && <Link to={`/sessions/${s.id}/report`}>Candidate report</Link>}
          {d.appeal && <div style={{ marginTop: 4 }}><Link to={`/appeals/${d.appeal.id}`}><span className="st warn">{STAGE_LABEL[d.appeal.stage]}</span></Link></div>}
        </div>
      </div>
    </div>
  );
}

function ReplayBody({ d, track, tel, obs, result }: { d: SessionDetail; track: Track; tel: NonNullable<SessionDetail['telemetry']>; obs: NonNullable<SessionDetail['observations']>; result: NonNullable<SessionDetail['result']> }) {
  const duration = (tel.samples.length - 1) * tel.dt;
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(4);
  const [view, setView] = useState<'map' | 'cabin'>('map');
  const [sel, setSel] = useState<number | null>(null);
  const tRef = useRef(0);
  tRef.current = t;

  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now();
    const step = (now: number) => {
      const next = tRef.current + ((now - last) / 1000) * rate;
      last = now;
      if (next >= duration) { setT(duration); setPlaying(false); return; }
      setT(next);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, rate, duration]);

  const jump = useCallback((f: Fault) => { setSel(f.id); setPlaying(false); setT(Math.max(0, f.timeSec - 2)); }, []);
  const cur = sampleAt(tel.samples, tel.dt, t);
  const gazeNow = [...obs.gaze].reverse().find((g) => g[0] <= t)?.[1] ?? 'C';
  const phase = obs.phases.find(([a, b]) => t >= a && t < b)?.[2] ?? '—';
  const selected = d.faults.find((f) => f.id === sel) ?? null;

  return (
    <>
      <Header d={d} />
      <div className="grid">
        <div className="card">
          <div className="tb">
            <h2>Replay</h2>
            <div className="tg" role="group" aria-label="View">
              <button aria-pressed={view === 'map'} onClick={() => setView('map')}>Bird's-eye</button>
              <button aria-pressed={view === 'cabin'} onClick={() => setView('cabin')}>Driver</button>
            </div>
          </div>
          <div className="vid">
            {view === 'map'
              ? <YardMap track={track} samples={tel.samples} dt={tel.dt} t={t} faults={d.faults} selectedId={sel} onPin={jump} />
              : <Cabin gaze={gazeNow} />}
            <span className="ov tl"><span className="rec" /> {mmssd(t)}</span>
            <span className="ov tr">{phase}</span>
          </div>
          <div className="ctl" style={{ marginTop: 12 }}>
            <button className="pri" onClick={() => { if (t >= duration) setT(0); setPlaying((p) => !p); }} aria-label={playing ? 'Pause' : 'Play'}>{playing ? 'Pause' : 'Play'}</button>
            <span className="clock">{mmss(t)} / {mmss(duration)}</span>
            <input type="range" min={0} max={duration} step={0.25} value={t} onChange={(e) => { setPlaying(false); setT(Number(e.target.value)); }} aria-label="Position in the test" />
            <select value={rate} onChange={(e) => setRate(Number(e.target.value))} aria-label="Playback speed">
              {[1, 2, 4, 8].map((r) => <option key={r} value={r}>{r}×</option>)}
            </select>
          </div>
          <Timeline duration={duration} t={t} onSeek={(x) => { setPlaying(false); setT(x); }} obs={obs} faults={d.faults} samples={tel.samples} dt={tel.dt} limit={LIMIT} onFault={jump} />
        </div>
        <div className="pane">
          <div className="card">
            <h2>Vehicle data</h2>
            <div className="tel" style={{ marginTop: 10 }}>
              <Gauge speed={cur[4]!} limit={LIMIT} />
              <div className="tl2"><span>Heading</span><b>{Math.round(((cur[3]! % 360) + 360) % 360)}°</b></div>
              <div className="tl2"><span>Direction</span><b>{cur[4]! < -0.5 ? 'Reversing' : cur[4]! > 0.5 ? 'Forward' : 'Stopped'}</b></div>
              <div className="tl2"><span>Acceleration</span><b>{Math.abs(cur[5]!).toFixed(2)} g</b></div>
              <div className="tl2"><span>Position</span><b>{cur[1]!.toFixed(0)}, {cur[2]!.toFixed(0)} m</b></div>
            </div>
          </div>
          <div className="card">
            <h2>Integrity</h2>
            <div className="integ" style={{ marginTop: 10 }}>
              <div><b>{obs.integrity.segmentsVerified}/{obs.integrity.segmentsTotal}</b>Video segments verified</div>
              {obs.integrity.cameras && obs.integrity.cameras.length > 1 && <div><b>{obs.integrity.cameras.map((c) => `${c.name} ${c.verified}/${c.total}`).join(' · ')}</b>Verified per camera</div>}
              {!!obs.integrity.tamperDetail?.length && <div><b>{obs.integrity.tamperDetail.map((t) => `${t.kind.replace(/_/g, ' ')} at ${Math.round(t.tSec)} s`).join(', ')}</b>Tamper reported</div>}
              <div><b style={obs.consent && (obs.consent.check !== 'ok' || obs.consent.method !== 'candidate_on_tablet') && obs.consent.check !== 'simulated' ? { color: 'var(--coral)' } : undefined}>{consentText(obs.consent)}</b>Candidate consent</div>
              <div><b>{obs.integrity.signaturesValid}/{obs.integrity.signaturesTotal}</b>Device signatures valid</div>
              <div><b>{obs.integrity.rtkFixedPct}%</b>RTK GPS fixed</div>
              <div><b>{obs.integrity.tamperEvents}</b>Tamper events</div>
            </div>
            <p className="note" style={{ marginTop: 8 }}>Clock {obs.integrity.clockOffsetMs} ms · Calibration {obs.integrity.calibration}</p>
          </div>
        </div>
      </div>
      <div className="lower">
        <div className="card">
          <div className="tb"><h2>Faults</h2><span className="note">{d.faults.length} detected · pass mark {d.rules.passMark}</span></div>
          {d.faults.length === 0 ? <p className="note">No faults.</p> : (
            <div className="faults">
              {d.faults.map((f) => (
                <button key={f.id} className={`f ${faultClass(f)} ${sel === f.id ? 'sel' : ''}`} onClick={() => jump(f)} aria-pressed={sel === f.id}>
                  <span className={`n ${faultClass(f)}`}>{f.id}</span>
                  <span><b>{f.title}</b><small>{mmss(f.timeSec)} · {f.measurement} · {f.limit}</small>
                    {f.status !== 'confirmed' && <span className="chip t">{f.status === 'overturned_auto' ? 'Removed by re-analysis' : 'Removed by two reviewers'}</span>}
                    {f.status === 'confirmed' && d.appeal?.faultId === f.id && <span className="chip a">Under appeal</span>}
                  </span>
                  <span className="p">{f.status === 'confirmed' ? `−${f.points}` : `0`}</span>
                </button>
              ))}
            </div>
          )}
          {selected && <Evidence f={selected} />}
        </div>
        <div className="pane">
          <div className="card">
            <h2>Competency</h2>
            <div className="bars">
              {result.byDomain.map((b) => (
                <div className="bar" key={b.id}>
                  <span>{b.name}</span>
                  <span className="tr"><span className={`fi ${b.earned / b.max < 0.5 ? 'c' : b.earned < b.max ? 'o' : ''}`} style={{ width: `${(b.earned / b.max) * 100}%` }} /></span>
                  <em>{b.earned}/{b.max}</em>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function Evidence({ f }: { f: Fault }) {
  return (
    <div style={{ marginTop: 14 }}>
      <h3>Evidence for fault {f.id}</h3>
      <p className="note" style={{ margin: '4px 0 8px' }}>{f.source} · confidence {Math.round(f.confidence * 100)}%</p>
      <div className="sc">
        <table>
          <thead><tr><th>Source</th><th className="r">Value</th><th>Quality</th><th>Used</th></tr></thead>
          <tbody>
            {f.measurements.map((m) => (
              <tr key={m.source}><td>{m.source}</td><td className="r">{m.valueCm !== undefined ? `${m.valueCm} cm` : '—'}</td><td>{m.quality}</td><td>{m.used ? 'Yes' : 'No'}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {f.statusNote && <p className="note" style={{ marginTop: 8 }}>{f.statusNote}</p>}
    </div>
  );
}


function consentText(c: import('../types').ConsentRecord | undefined): string {
  if (!c || c.check === 'missing') return 'None recorded';
  const when = c.confirmedAt ? dateTimeOf(c.confirmedAt) : '';
  if (c.check === 'simulated') return 'Simulated (mock data)';
  if (c.check === 'timing') return `Recorded ${when}, but the time does not fit the test`;
  const by = c.method === 'candidate_on_tablet' ? 'Candidate confirmed on the tablet' : 'Operator attested (candidate did not confirm)';
  return `${by}, ${when}, wording ${c.wordingVersion}${c.operatorId ? `, operator ${c.operatorId}` : ''}`;
}
