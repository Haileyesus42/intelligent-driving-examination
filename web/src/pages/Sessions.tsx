import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Async, Empty } from '../components/Common';
import { STAGE_LABEL, STATE_CLASS, STATE_LABEL, timeOf } from '../format';
import { useLoad } from '../hooks';
import { useAuth } from '../auth';

const FILTERS = [['all', 'All'], ['pass', 'Pass'], ['fail', 'Fail'], ['appeal', 'Appealed'], ['other', 'Scoring / invalid']] as const;

export function SessionsPage() {
  const { user } = useAuth();
  const state = useLoad(() => api.sessions(), []);
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all');
  const nav = useNavigate();
  const blind = user?.role === 'reviewer' || user?.role === 'second_reviewer';
  return (
    <>
      <div className="vh">
        <h1>Test sessions</h1>
        <p>{blind ? 'Assigned sessions only. Candidate names hidden.' : 'Select a session to review evidence.'}</p>
      </div>
      {!blind && <LiveNowCard />}
      <Async state={state}>
        {({ sessions }) => {
          const rows = sessions.filter((s) => filter === 'all' || (filter === 'appeal' ? !!s.appealId : filter === 'other' ? s.state === 'scoring' || s.state === 'invalid' : s.state === filter));
          return (
            <>
              <div className="flt" role="group" aria-label="Filter sessions">
                {FILTERS.map(([k, l]) => <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}
              </div>
              {rows.length === 0 ? <Empty title="No sessions match">Try another filter.</Empty> : (
                <div className="card sc">
                  <table className="stack">
                    <thead><tr><th>ID</th><th>Time</th><th>Candidate</th><th>Category</th><th>Kit</th><th className="r">Score</th><th>Result</th><th>Appeal</th></tr></thead>
                    <tbody>
                      {rows.map((s) => (
                        <tr key={s.id} className="open" onClick={() => nav(`/sessions/${s.id}`)}>
                          <td data-l="ID"><a href={`/sessions/${s.id}`} onClick={(e) => { e.preventDefault(); e.stopPropagation(); nav(`/sessions/${s.id}`); }}><b>{s.id}</b></a></td>
                          <td data-l="Time">{timeOf(s.startedAt)}</td>
                          <td data-l="Candidate">{s.candidateName ?? <span className="note">Hidden (blind review)</span>}</td>
                          <td data-l="Category">{s.category}</td>
                          <td data-l="Kit">{s.kit}</td>
                          <td className="r" data-l="Score">{s.score ?? '—'}</td>
                          <td data-l="Result"><span className={`st ${STATE_CLASS[s.state]}`}>{STATE_LABEL[s.state]}</span></td>
                          <td data-l="Appeal">{s.appealStage ? <span className="st warn">{STAGE_LABEL[s.appealStage]}</span> : ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          );
        }}
      </Async>
    </>
  );
}


function LiveNowCard() {
  return (
    <Link className="live-card" to="/live" aria-label="Open live bus session">
      <div className="live-card-main">
        <span className="live-card-kicker"><i className="live-dot" /> Live now</span>
        <h2>Bus practical <span style={{ opacity: .64, fontWeight: 600 }}>· S-0423</span></h2>
        <p>Tsegaye B. · Bus · 6 cameras · Kit K-04</p>
      </div>
      <div className="live-card-count"><span><b>6/6</b>cameras</span></div>
      <span className="live-card-go">Open monitor →</span>
    </Link>
  );
}
