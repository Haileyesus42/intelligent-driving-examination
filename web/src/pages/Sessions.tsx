import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { isOpenStage, ResultBadge } from '../components/Badges';
import { Load } from '../components/Load';
import { DataTable, type Column } from '../design/DataTable';
import { Button, Panel, StatusBadge } from '../design/primitives';
import { t, type StringKey } from '../design/strings';
import { STAGE_LABEL, startOf } from '../format';
import { useLoad } from '../hooks';
import type { SessionSummary } from '../types';

const columns = (base: string): Column<SessionSummary>[] => [
  { key: 'id', label: t('colSession'), value: (s) => s.id, render: (s) => <Link className="mono" tabIndex={-1} to={`${base}/${s.id}`} onClick={(e) => e.stopPropagation()}>{s.id}</Link> },
  { key: 'time', label: t('colStart'), value: (s) => s.startedAt, render: (s) => <span className="mono">{startOf(s.startedAt)}</span> },
  { key: 'who', label: t('colCandidate'), value: (s) => s.candidateName ?? t('hiddenName') },
  { key: 'cat', label: t('colCategory'), value: (s) => s.category },
  { key: 'kit', label: t('colKit'), value: (s) => s.kit },
  { key: 'centre', label: t('colCentre'), value: (s) => s.centre },
  { key: 'score', label: t('colScore'), value: (s) => s.score, numeric: true },
  { key: 'result', label: t('colResult'), value: (s) => s.state, render: (s) => <ResultBadge s={s} /> },
  { key: 'appeal', label: t('colAppeal'), value: (s) => s.appealStage, render: (s) => (s.appealStage ? <StatusBadge tone={isOpenStage(s.appealStage) ? 'warn' : 'neutral'}>{STAGE_LABEL[s.appealStage]}</StatusBadge> : '—') },
];
const BRIEF = ['id', 'time', 'kit', 'score', 'result', 'appeal'];

export function SessionTable({ rows, brief, base = '/sessions', search, onSearch }: { rows: SessionSummary[]; brief?: boolean; base?: string; search?: string; onSearch?: (q: string) => void }) {
  const nav = useNavigate();
  const all = columns(base);
  return <DataTable search={search} onSearch={onSearch} label={t('allSessions')} rows={rows} columns={brief ? all.filter((c) => BRIEF.includes(c.key)) : all} rowKey={(s) => s.id} onOpen={(s) => nav(`${base}/${s.id}`, { state: { list: rows.map((r) => `${base}/${r.id}`) } })} />;
}

const FILTERS: [string, StringKey][] = [['all', 'filterAll'], ['pass', 'filterPass'], ['fail', 'filterFail'], ['appeal', 'filterAppeal'], ['other', 'filterOther']];
const inFilter = (s: SessionSummary, f: string): boolean =>
  f === 'all' || (f === 'appeal' ? !!s.appealId : f === 'other' ? s.state === 'scoring' || s.state === 'invalid' : s.state === f);

export function SessionsPage({ base }: { base?: string }) {
  const { user } = useAuth();
  const state = useLoad(() => api.sessions(), []);
  // Kept in the address, so that going back to the list keeps them.
  const [params, setParams] = useSearchParams();
  const filter = params.get('filter') ?? 'all';
  // The address follows a moment behind typing, so the box holds its own text.
  const [search, setSearch] = useState(params.get('q') ?? '');
  const arrivedBy = useNavigationType();
  const { key } = useLocation();
  useEffect(() => { if (arrivedBy !== 'REPLACE') setSearch(params.get('q') ?? ''); }, [key]);
  // Built from the browser's address, which is current even before the page has re-rendered.
  const set = (name: string, value: string) => {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(name, value); else next.delete(name);
    setParams(next, { replace: true });
  };
  const blind = user?.role === 'reviewer' || user?.role === 'second_reviewer';
  return (
    <div className="stack-v">
      <div><h1>{t('sessionsTitle')}</h1><p className="muted">{t(blind ? 'sessionsBlind' : 'sessionsOpen')}</p></div>
      <div className="fx-row" role="group" aria-label={t('filterGroup')}>
        {FILTERS.map(([k, label]) => <Button key={k} aria-pressed={filter === k} onClick={() => set('filter', k === 'all' ? '' : k)}>{t(label)}</Button>)}
      </div>
      <Load state={state}>{({ sessions }) => <Panel title={t('allSessions')} flush><SessionTable base={base} search={search} onSearch={(q) => { setSearch(q); set('q', q); }} rows={sessions.filter((s) => inFilter(s, filter))} /></Panel>}</Load>
    </div>
  );
}
