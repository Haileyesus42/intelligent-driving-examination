import { api } from '../api';
import { Async } from '../components/Common';
import { useLoad } from '../hooks';
import type { Oversight } from '../types';

export function OversightPage() {
  const state = useLoad(() => api.oversight(), []);
  return <Async state={state}>{(o) => <View o={o} />}</Async>;
}

const pct = (a: number, b: number) => `${((a / b) * 100).toFixed(1)}%`;

function View({ o }: { o: Oversight }) {
  const m = o.matrix;
  return (
    <>
      <div className="vh"><h1>Oversight</h1><p>{o.headline}.</p></div>
      {o.source === 'mock' && <p className="note" role="note">Illustrative figures. They are not calculated from the tests in this system.</p>}
      <div className="kpis">
        <div><b>{o.tests}</b><span>Tests compared</span></div>
        <div><b>{pct(o.examinerPass, o.tests)}</b><span>Examiners passed</span></div>
        <div><b>{pct(o.systemPass, o.tests)}</b><span>System passed</span></div>
        <div className="hot"><b>{o.examinerPassWithSerious}</b><span>Examiner passes with a serious fault</span></div>
        <div><b>{o.appeals.total}</b><span>Appeals ({pct(o.appeals.total, o.tests)})</span></div>
        <div><b>{o.overridesWithTwoApprovals}</b><span>Overrides approved by two reviewers</span></div>
      </div>
      <div className="two">
        <div className="card"><h2>Examiner vs system</h2>
          <div className="mx" role="group" aria-label="Examiner versus system results">
            <div className="h" /><div className="h">System pass</div><div className="h">System fail</div>
            <div className="h">Examiner pass</div><div><b>{m.bothPass}</b>agree</div><div className="hot"><b>{m.examinerOnlyPass}</b>disagree</div>
            <div className="h">Examiner fail</div><div><b>{m.systemOnlyPass}</b>disagree</div><div><b>{m.bothFail}</b>agree</div>
          </div></div>
        <div className="card"><h2>Most common faults</h2>
          <div className="bars">{o.commonFaults.map(([n, c]) => <div className="bar" key={n}><span>{n}</span><span className="tr"><span className="fi" style={{ width: `${(c / (o.commonFaults[0]?.[1] ?? 1)) * 100}%` }} /></span><em>{c}%</em></div>)}</div></div>
        <div className="card wide"><h2>Weekly pass rate</h2><Trend a={o.weekly.examiner} b={o.weekly.system} /></div>
        <div className="card"><h2>Pass rate by centre</h2>
          <div className="sc"><table><thead><tr><th>Centre</th><th className="r">Examiner</th><th className="r">System</th></tr></thead>
            <tbody>{o.centres.map(([n, e, s]) => <tr key={n}><td>{n}</td><td className="r">{e}%</td><td className="r">{s}%</td></tr>)}</tbody></table></div></div>
        <div className="card"><h2>Reviewer override rate</h2>
          <div className="sc"><table><thead><tr><th>Reviewer</th><th className="r">Overrides</th><th><span className="sr-only">Note</span></th></tr></thead>
            <tbody>{o.reviewers.map(([n, r]) => <tr key={n}><td>{n}</td><td className="r">{r}%</td><td>{r > 3 * o.networkOverrideAvg && <span className="flag">Far above average ({o.networkOverrideAvg}%)</span>}</td></tr>)}</tbody></table></div></div>
      </div>
    </>
  );
}

function Trend({ a, b }: { a: number[]; b: number[] }) {
  const W = 700, H = 220, L = 46, R = 124, T = 14, B = 30;
  const x = (i: number) => L + (i / (a.length - 1)) * (W - L - R);
  const y = (v: number) => T + (1 - v / 100) * (H - T - B);
  const line = (s: number[]) => s.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  return (
    <>
      <div className="sc" tabIndex={0} role="region" aria-label="Weekly pass rate chart"><svg id="trend" style={{ minWidth: 560 }} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Weekly pass rate for examiners and the system">
        {[0, 25, 50, 75, 100].map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--rule)" /><text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="12" fill="var(--mut)">{v}%</text></g>)}
        {a.map((_, i) => <text key={i} x={x(i)} y={H - 8} textAnchor="middle" fontSize="12" fill="var(--mut)">W{i + 1}</text>)}
        <polyline points={line(a)} fill="none" stroke="var(--coral)" strokeWidth="2.5" strokeLinejoin="round" />
        <polyline points={line(b)} fill="none" stroke="var(--teal)" strokeWidth="2.5" strokeLinejoin="round" />
        <text x={W - R + 8} y={y(a[a.length - 1]!) + 4} fontSize="13" fill="var(--coral)" fontWeight="600">Examiners {a[a.length - 1]}%</text>
        <text x={W - R + 8} y={y(b[b.length - 1]!) + 4} fontSize="13" fill="var(--teal)" fontWeight="600">System {b[b.length - 1]}%</text>
      </svg></div>
      <div className="leg"><span><i style={{ background: 'var(--coral)' }} />Examiners</span><span><i style={{ background: 'var(--teal)' }} />System</span></div>
    </>
  );
}
