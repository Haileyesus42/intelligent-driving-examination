import { api } from '../api';
import { Load } from '../components/Load';
import { Panel, StatusBadge } from '../design/primitives';
import { t } from '../design/strings';
import { useLoad } from '../hooks';
import type { Oversight } from '../types';

export function OversightPage() {
  const state = useLoad(() => api.oversight(), []);
  return <Load state={state}>{(o) => <View o={o} />}</Load>;
}

const pct = (a: number, b: number) => `${((a / b) * 100).toFixed(1)}%`;

function View({ o }: { o: Oversight }) {
  const m = o.matrix;
  const kpis: [string | number, string][] = [
    [o.tests, 'Tests compared'], [pct(o.examinerPass, o.tests), 'Examiners passed'], [pct(o.systemPass, o.tests), 'System passed'],
    [o.examinerPassWithSerious, 'Examiner passes with a serious fault'], [`${o.appeals.total}`, `Appeals (${pct(o.appeals.total, o.tests)})`], [o.overridesWithTwoApprovals, 'Overrides approved by two reviewers'],
  ];
  return (
    <div className="stack-v">
      <div><h1>{t('oversightTitle')}</h1><p className="muted">{o.headline}.</p></div>
      {o.source === 'mock' && <div role="note"><StatusBadge tone="provisional">{t('illustrative')}</StatusBadge> <span className="muted">{t('illustrativeWhy')}</span></div>}
      <dl className="tiles">{kpis.map(([v, label]) => <div className="tile-n" key={label}><dt>{label}</dt><dd>{v}</dd></div>)}</dl>
      <div className="cards">
        <Panel title="Examiner vs system">
          <div className="matrix" role="group" aria-label="Examiner versus system results">
            <span /><span className="muted">System pass</span><span className="muted">System fail</span>
            <span className="muted">Examiner pass</span><div><b>{m.bothPass}</b>agree</div><div className="differ"><b>{m.examinerOnlyPass}</b>disagree</div>
            <span className="muted">Examiner fail</span><div className="differ"><b>{m.systemOnlyPass}</b>disagree</div><div><b>{m.bothFail}</b>agree</div>
          </div>
        </Panel>
        <Panel title="Most common faults">
          {o.commonFaults.map(([n, c]) => <div className="hbar" key={n}><span>{n}</span><span className="track"><span style={{ width: `${(c / (o.commonFaults[0]?.[1] ?? 1)) * 100}%` }} /></span><span className="mono">{c}%</span></div>)}
        </Panel>
        <Panel title="Weekly pass rate" className="wide"><Trend a={o.weekly.examiner} b={o.weekly.system} /></Panel>
        <Panel title="Pass rate by centre" flush>
          <table className="plain"><thead><tr><th>Centre</th><th className="fx-num">Examiner</th><th className="fx-num">System</th></tr></thead>
            <tbody>{o.centres.map(([n, e, s]) => <tr key={n}><td>{n}</td><td className="fx-num">{e}%</td><td className="fx-num">{s}%</td></tr>)}</tbody></table>
        </Panel>
        <Panel title="Reviewer override rate" flush>
          <table className="plain"><thead><tr><th>Reviewer</th><th className="fx-num">Overrides</th><th><span className="sr">Note</span></th></tr></thead>
            <tbody>{o.reviewers.map(([n, r]) => <tr key={n}><td>{n}</td><td className="fx-num">{r}%</td><td>{r > 3 * o.networkOverrideAvg && <StatusBadge tone="warn">Far above average ({o.networkOverrideAvg}%)</StatusBadge>}</td></tr>)}</tbody></table>
        </Panel>
      </div>
    </div>
  );
}

function Trend({ a, b }: { a: number[]; b: number[] }) {
  const W = 700, H = 220, L = 46, R = 124, T = 14, B = 30;
  const x = (i: number) => L + (i / (a.length - 1)) * (W - L - R);
  const y = (v: number) => T + (1 - v / 100) * (H - T - B);
  const line = (s: number[]) => s.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  return (
    <>
      <div className="scroll" tabIndex={0} role="region" aria-label="Weekly pass rate chart"><svg id="trend" style={{ minWidth: 560 }} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Weekly pass rate for examiners and the system">
        {[0, 25, 50, 75, 100].map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--fx-line)" /><text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="12" fill="var(--fx-muted)">{v}%</text></g>)}
        {a.map((_, i) => <text key={i} x={x(i)} y={H - 8} textAnchor="middle" fontSize="12" fill="var(--fx-muted)">W{i + 1}</text>)}
        <polyline points={line(a)} fill="none" stroke="var(--fx-muted)" strokeDasharray="6 4" strokeWidth="2.5" strokeLinejoin="round" />
        <polyline points={line(b)} fill="none" stroke="var(--fx-accent)" strokeWidth="2.5" strokeLinejoin="round" />
        <text x={W - R + 8} y={y(a[a.length - 1]!) + 4} fontSize="13" fill="var(--fx-muted)" fontWeight="600">Examiners {a[a.length - 1]}%</text>
        <text x={W - R + 8} y={y(b[b.length - 1]!) + 4} fontSize="13" fill="var(--fx-accent)" fontWeight="600">System {b[b.length - 1]}%</text>
      </svg></div>
      <p className="muted">Examiners: dashed line. System: solid line.</p>
    </>
  );
}
