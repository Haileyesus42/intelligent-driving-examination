import type { KeyboardEvent } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { ageOf, type QueueItem } from '../design/queue';
import { Button, Panel, StateView, StatusBadge } from '../design/primitives';
import { t, type StringKey } from '../design/strings';
import { timeOf } from '../format';
import type { Queue } from '../queueData';

const TYPES: [QueueItem['type'], StringKey, string[]][] = [
  ['appeal', 'queueAppeals', ['manager', 'auditor', 'reviewer', 'second_reviewer']],
  ['request', 'queueRequests', ['manager', 'auditor']],
  ['kit', 'queueKits', ['manager', 'auditor']],
  ['assessment', 'queueAssessments', ['manager', 'auditor', 'assessor']],
];
const TYPE_LABEL: Record<QueueItem['type'], StringKey> = { appeal: 'typeAppeal', request: 'typeRequest', kit: 'typeKit', assessment: 'typeAssessment' };

/** J and K move between items; Enter is the link's own behaviour. */
function move(e: KeyboardEvent<HTMLElement>) {
  if (e.ctrlKey || e.metaKey || e.altKey || (e.key !== 'j' && e.key !== 'k')) return;
  const links = [...e.currentTarget.querySelectorAll<HTMLAnchorElement>('a.q-item')];
  const at = links.indexOf(document.activeElement as HTMLAnchorElement);
  links[Math.max(0, Math.min(links.length - 1, at + (e.key === 'j' ? 1 : -1)))]?.focus();
  e.preventDefault();
}

export function QueuePage() {
  const { user } = useAuth();
  const queue = useOutletContext<Queue>();
  const [params, setParams] = useSearchParams();
  const types = TYPES.filter(([, , roles]) => roles.includes(user!.role));
  const type = types.find(([k]) => k === params.get('type'))?.[0] ?? null;
  const closed = params.get('show') === 'closed';
  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  const items = queue.items.filter((i) => i.closed === closed && (!type || i.type === type));
  const mine = items.filter((i) => i.needsYou), others = items.filter((i) => !i.needsYou);
  const list = items.map((i) => i.href);

  const group = (title: string, rows: QueueItem[], empty: string) => (
    <Panel title={`${title} (${rows.length})`} flush>
      {rows.length === 0 ? <p className="muted q-empty">{empty}</p> : (
        <ul className="list">{rows.map((i) => (
          <li key={i.key}>
            <Link className="q-item" to={i.href} state={{ list }}>
              <StatusBadge tone={!i.needsYou ? 'neutral' : i.type === 'kit' ? 'crit' : 'warn'}>{t(TYPE_LABEL[i.type])}</StatusBadge>
              <span className="mono">{i.ref}</span>
              <span className="grow">{i.title}<small>{i.detail}{i.at ? ` · ${ageOf(i.at)}` : ''}</small></span>
            </Link>
          </li>
        ))}</ul>
      )}
    </Panel>
  );

  return (
    <div className="stack-v" onKeyDown={move}>
      <div className="fx-row">
        <h1>{t('navQueue')}</h1>
        {queue.updated && <span className="muted">{t('updated', { time: timeOf(queue.updated.toISOString()) })}</span>}
      </div>
      <div className="fx-row">
        {types.length > 1 && (
          <span className="fx-row" role="group" aria-label={t('queueType')}>
            <Button aria-pressed={type === null} onClick={() => set('type', null)}>{t('filterAll')}</Button>
            {types.map(([k, label]) => <Button key={k} aria-pressed={type === k} onClick={() => set('type', k)}>{t(label)}</Button>)}
          </span>
        )}
        <span className="fx-row" role="group" aria-label={t('queueShow')} style={{ marginLeft: 'auto' }}>
          <Button aria-pressed={!closed} onClick={() => set('show', null)}>{t('queueOpen')}</Button>
          <Button aria-pressed={closed} onClick={() => set('show', 'closed')}>{t('queueClosed')}</Button>
        </span>
      </div>
      {queue.failed.length > 0 && <StateView state="partial" detail={t('queueFailed', { what: queue.failed.join(', ') })} onRetry={queue.reload} />}
      {queue.loading ? <StateView state="loading" /> : closed
        ? group(t('queueClosed'), items, t('queueNothing'))
        : <>{group(t('needsYou'), mine, t('queueNothing'))}{(others.length > 0 || user!.role === 'manager') && group(t('waitingOthers'), others, t('queueNothing'))}</>}
    </div>
  );
}
