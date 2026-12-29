import type { ReactNode } from 'react';
import { compare, hasDisagreement, timecode } from './logic';
import { Button, Icon, StatusBadge, type Tone } from './primitives';
import { t } from './strings';

export interface Evidence {
  ruleId: string; title: string; timeSec: number; severity: Tone; severityLabel: string; measurement: string; limit: string;
  source: string; confidence: number; points: number;
}
export function EvidenceCard({ e, onJump, removed, children }: { e: Evidence; onJump?: () => void; removed?: string; children?: ReactNode }) {
  return (
    <article className="evidence" aria-label={e.title}>
      <div className="fx-row"><StatusBadge tone={e.severity}>{e.severityLabel}</StatusBadge><StatusBadge tone={removed ? 'neutral' : 'provisional'}>{removed ?? t('provisional')}</StatusBadge><b>{e.title}</b></div>
      <dl>
        <dt>Rule</dt><dd className="mono">{e.ruleId}</dd>
        <dt>Time</dt><dd className="mono">{timecode(e.timeSec)}</dd>
        <dt>Measured</dt><dd>{e.measurement} <span className="muted">({e.limit})</span></dd>
        <dt>Source</dt><dd>{e.source}</dd>
        <dt>Confidence</dt><dd>{Math.round(e.confidence * 100)}% <span className="muted">(quality formula, not a probability)</span></dd>
        <dt>Points</dt><dd className="mono">−{e.points}</dd>
        <dt>Clip</dt><dd className="muted">{t('notAvailable')}: {t('noVideoWhy')}</dd>
      </dl>
      {children}
      {onJump && <div><Button onClick={onJump}><Icon name="play" />Go to {timecode(e.timeSec)}</Button></div>}
    </article>
  );
}

export function DiffChip({ system, assessor }: { system: number; assessor: number | null }) {
  const a = compare(system, assessor);
  if (a.kind === 'pending') return <StatusBadge tone="neutral">Not submitted</StatusBadge>;
  if (a.kind === 'agree') return <StatusBadge tone="ok">Agrees</StatusBadge>;
  return <StatusBadge tone="warn">Differs {a.delta > 0 ? '+' : '−'}{Math.abs(a.delta)}</StatusBadge>;
}

export interface ComparisonItem { id: string; label: string; system: number; assessors: (number | null)[] }
/** Points deducted per item: the system beside each assessor. */
export function ComparisonGrid({ items, assessors, onlyDisagreements }: { items: ComparisonItem[]; assessors: string[]; onlyDisagreements: boolean }) {
  const rows = items.filter((i) => !onlyDisagreements || hasDisagreement(i.system, i.assessors));
  return (
    <div className="scroll" tabIndex={0} role="region" aria-label="Score comparison table">
      <table className="grid-t" aria-label="Score comparison">
        <thead><tr><th>Item</th><th className="fx-num">System</th>{assessors.map((a) => <th key={a}>{a}</th>)}</tr></thead>
        <tbody>
          {rows.map((i) => (
            <tr key={i.id}>
              <td>{i.label}</td><td className="fx-num">−{i.system}</td>
              {i.assessors.map((v, n) => <td key={assessors[n]}><span className="mono">{v === null ? '—' : `−${v}`}</span> <DiffChip system={i.system} assessor={v} /></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AuditRow({ at, actor, action, entity }: { at: string; actor: string; action: string; entity: string }) {
  return (
    <div className="audit" role="listitem">
      <time className="mono muted" dateTime={at}>{at.slice(0, 19).replace('T', ' ')}Z</time>
      <b>{actor}</b><span className="mono">{action}</span><span className="mono muted">{entity}</span>
    </div>
  );
}
