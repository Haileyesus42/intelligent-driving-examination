import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { Load } from '../components/Load';
import { DiffChip } from '../design/evidence';
import { timecode } from '../design/logic';
import { Button, Panel, StateView, StatusBadge } from '../design/primitives';
import { t } from '../design/strings';
import { useLoad } from '../hooks';
import type { Comparison } from '../types';

export function ComparisonPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const state = useLoad(() => api.comparison(id), [id]);
  return (
    <div className="stack-v">
      <div className="fx-row">
        <h1>{t('comparison')} <span className="mono">{id}</span></h1>
        <Link style={{ marginLeft: 'auto' }} to={user?.role === 'assessor' ? '/assessments' : `/sessions/${id}`}>{user?.role === 'assessor' ? t('navAssessments') : id}</Link>
      </div>
      <p className="muted">{t('advisory')}</p>
      <StateView state="partial" title={t('dryRun')} detail={t('noVideoScoring')} />
      <Load state={state}>{(d) => <Table d={d} />}</Load>
    </div>
  );
}

function Table({ d }: { d: Comparison }) {
  const [only, setOnly] = useState(false);
  const rows = d.items.filter((i) => !only || i.differs);
  const result = (total: number | null, passed: boolean | null) =>
    total === null ? <StatusBadge tone="neutral">Not submitted</StatusBadge> : <><span className="mono">{total}/100</span> <StatusBadge tone={passed ? 'ok' : 'crit'}>{passed ? 'Pass' : 'Fail'}</StatusBadge></>;
  return (
    <Panel title={t('comparison')} flush actions={<Button aria-pressed={only} onClick={() => setOnly(!only)}>{t('disagreements')}</Button>}>
      <div className="scroll" tabIndex={0} role="region" aria-label={t('comparison')}>
        <table className="grid-t" aria-label={t('comparison')}>
          <thead><tr><th>{t('rule')}</th><th>{t('system')}</th>{d.assessors.map((a, n) => <th key={a.assessmentId}>{a.name ?? `${t('colAssessor')} ${n + 1}`}</th>)}</tr></thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.ruleId}>
                <td data-l={t('rule')}>{i.title}</td>
                <td data-l={t('system')}><span className="mono">{i.system ? `−${i.system.points} at ${timecode(i.system.timeSec)}` : '0'}</span></td>
                {i.assessors.map((a, n) => (
                  <td key={d.assessors[n]!.assessmentId} data-l={d.assessors[n]!.name ?? `${t('colAssessor')} ${n + 1}`}>
                    {a && <span className="mono">{a.points ? `−${a.points} at ${a.times.map(timecode).join(', ')}` : '0'} </span>}
                    <DiffChip system={i.system?.points ?? 0} assessor={a?.points ?? null} />
                  </td>
                ))}
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={2 + d.assessors.length}>{t('noDifferences')}</td></tr>}
            <tr>
              <td data-l={t('rule')}><b>{t('total')}</b></td>
              <td data-l={t('system')}>{d.system ? result(d.system.total, d.system.passed) : '—'}</td>
              {d.assessors.map((a) => <td key={a.assessmentId} data-l={a.name ?? t('colAssessor')}>{result(a.total, a.passed)}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
