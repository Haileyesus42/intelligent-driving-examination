import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { Async } from '../components/Common';
import { YardMap, sampleAt } from '../components/YardMap';
import { Ring } from '../components/Widgets';
import { STATE_LABEL, dateTimeOf, mmss } from '../format';
import { useLoad } from '../hooks';

/** The candidate's report: where points were lost, with the evidence, and where they were earned. */
export function ReportPage() {
  const { id = '' } = useParams();
  const { user, ready } = useAuth();
  const state = useLoad(async () => {
    const d = await api.session(id);
    return { d, track: d.trackId ? await api.track(d.trackId) : null };
  }, [id]);
  if (ready && !user) return <p style={{ padding: 24 }}>Please <Link to="/login">sign in</Link> to see this report.</p>;
  return (
    <div style={{ padding: 'clamp(8px,3vw,32px)' }}>
      <p className="row" style={{ maxWidth: 920, margin: '0 auto 12px' }}><Link to={`/sessions/${id}`}>← Back to replay</Link><button onClick={() => window.print()}>Print</button></p>
      <Async state={state}>
        {({ d, track }) => {
          const r = d.result;
          if (!r || !d.observations || !d.telemetry) return <div className="doc"><div className="dbody"><h1>No report available</h1><p className="note">{d.session.stateNote ?? 'This test has not been scored yet.'}</p></div></div>;
          const lost = d.faults.filter((f) => f.status === 'confirmed');
          const removed = d.faults.filter((f) => f.status !== 'confirmed');
          return (
            <div className="doc">
              <div className="dtop"><div className="logo"><span className="mark"><i /></span>Fetena</div><span className="sm">Practical driving test report</span></div>
              <div className="dbody">
                <div className="dh">
                  <div style={{ flex: 1 }}>
                    <h1>{d.session.candidateName ?? 'Candidate'}</h1>
                    <p className="note">{d.session.id} · {dateTimeOf(d.session.startedAt)} · {d.session.category} · {d.rules.id} {d.rules.version}</p>
                  </div>
                </div>
                <div className="verdict">
                  <Ring value={r.total} pass={r.passed} />
                  <div>
                    <div className={`big ${r.passed ? 'pass' : 'fail'}`}>{STATE_LABEL[d.session.state]}</div>
                    <p className="note">{r.failedByFault ? 'A critical fault ended the test.' : `Pass mark is ${d.rules.passMark}. You scored ${r.total}.`}</p>
                    {d.session.firstScore !== null && d.session.firstScore !== d.session.score && <p className="note">Your first result was {d.session.firstScore}. It changed after your appeal.</p>}
                  </div>
                </div>
                <section className="sec">
                  <h2>Where your points came from</h2>
                  <div className="bars">
                    {r.byDomain.map((b) => (
                      <div className="bar" key={b.id}><span>{b.name}</span>
                        <span className="tr"><span className={`fi ${b.earned / b.max < 0.5 ? 'c' : b.earned < b.max ? 'o' : ''}`} style={{ width: `${(b.earned / b.max) * 100}%` }} /></span>
                        <em>{b.earned}/{b.max}</em></div>
                    ))}
                  </div>
                </section>
                <section className="sec">
                  <h2>Points lost</h2>
                  {lost.length === 0 && <p className="note">No points were lost.</p>}
                  {lost.map((f) => {
                    const p = sampleAt(d.telemetry!.samples, d.telemetry!.dt, f.timeSec);
                    return (
                      <div className="ded" key={f.id}>
                        {track && <YardMap track={track} samples={d.telemetry!.samples} dt={d.telemetry!.dt} faults={[f]} focus={{ x: p[1]!, y: p[2]! }} selectedId={f.id} label={`Where fault ${f.id} happened`} />}
                        <div>
                          <h3>{f.id}. {f.title} <span className="fail">−{f.points}</span></h3>
                          <p className="note">At {mmss(f.timeSec)} · {f.measurement} · {f.limit}</p>
                          <p className="note">How we know: {f.source}</p>
                          <p style={{ marginTop: 8 }}><b>Next time:</b> {f.tip}</p>
                        </div>
                      </div>
                    );
                  })}
                </section>
                {removed.length > 0 && (
                  <section className="sec"><h2>Faults removed</h2>
                    {removed.map((f) => <p key={f.id} className="note" style={{ marginBottom: 6 }}><b>{f.title}</b> was removed. {f.statusNote}</p>)}
                  </section>
                )}
                <section className="sec">
                  <h2>What you did well</h2>
                  <ul className="oklist">{d.observations.positives.map(([t, text]) => <li key={t}>{text} <span className="note">({mmss(t)})</span></li>)}</ul>
                </section>
                <section className="sec">
                  <h2>If you disagree</h2>
                  <p>You may ask for a review of one fault, once. A reviewer who does not see your name looks at it. Removing a fault needs a second reviewer. Sign in at /candidate with your code to see your deadline.</p>
                </section>
              </div>
            </div>
          );
        }}
      </Async>
    </div>
  );
}
