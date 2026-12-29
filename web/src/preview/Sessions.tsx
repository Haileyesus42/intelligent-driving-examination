import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { DataTable, type Column } from '../design/DataTable';
import { Panel, StatusBadge } from '../design/primitives';
import { timeOf } from '../format';
import { useLoad } from '../hooks';
import type { SessionSummary } from '../types';
import { isOpenStage, Load, ResultBadge, stageLabel } from './shared';

const COLUMNS: Column<SessionSummary>[] = [
  { key: 'id', label: 'Session', value: (s) => s.id, render: (s) => <span className="mono">{s.id}</span> },
  { key: 'time', label: 'Start', value: (s) => s.startedAt, render: (s) => <span className="mono">{timeOf(s.startedAt)}</span> },
  { key: 'who', label: 'Candidate', value: (s) => s.candidateName ?? 'Hidden' },
  { key: 'cat', label: 'Category', value: (s) => s.category },
  { key: 'kit', label: 'Kit', value: (s) => s.kit },
  { key: 'centre', label: 'Centre', value: (s) => s.centre ?? 'Hidden' },
  { key: 'score', label: 'Score', value: (s) => s.score, numeric: true },
  { key: 'result', label: 'Result', value: (s) => s.state, render: (s) => <ResultBadge s={s} /> },
  { key: 'appeal', label: 'Appeal', value: (s) => s.appealStage, render: (s) => (s.appealStage ? <StatusBadge tone={isOpenStage(s.appealStage) ? 'warn' : 'neutral'}>{stageLabel(s.appealStage)}</StatusBadge> : '—') },
];

const BRIEF = ['id', 'time', 'kit', 'score', 'result', 'appeal'];

export function SessionTable({ rows, brief }: { rows: SessionSummary[]; brief?: boolean }) {
  const nav = useNavigate();
  return <DataTable label="Sessions" rows={rows} columns={brief ? COLUMNS.filter((c) => BRIEF.includes(c.key)) : COLUMNS} rowKey={(s) => s.id} onOpen={(s) => nav(`/preview/sessions/${s.id}`)} />;
}

export function Sessions() {
  const state = useLoad(() => api.sessions(), []);
  return (
    <div className="stack-v">
      <h1>Sessions</h1>
      <Load state={state}>{({ sessions }) => <Panel title="All sessions you can see" flush><SessionTable rows={sessions} /></Panel>}</Load>
    </div>
  );
}
