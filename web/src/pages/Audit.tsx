import { useState } from 'react';
import { api } from '../api';
import { Load } from '../components/Load';
import { DataTable, type Column } from '../design/DataTable';
import { Button, Panel, StatusBadge } from '../design/primitives';
import { t } from '../design/strings';
import { dateTimeOf } from '../format';
import { useLoad } from '../hooks';
import type { AuditEvent, AuditVerification } from '../types';

const COLUMNS: Column<AuditEvent>[] = [
  { key: 'seq', label: t('colSeq'), value: (e) => e.seq, numeric: true },
  { key: 'at', label: t('colTime'), value: (e) => e.at, render: (e) => <span className="mono">{dateTimeOf(e.at)}</span> },
  { key: 'who', label: t('colWho'), value: (e) => e.actor_role ?? '—' },
  { key: 'action', label: t('colAction'), value: (e) => e.action },
  { key: 'entity', label: t('colEntity'), value: (e) => e.entity },
  { key: 'hash', label: t('colHash'), value: (e) => e.hash, render: (e) => <span className="mono">{e.hash.slice(0, 10)}…</span> },
];

export function AuditPage() {
  const state = useLoad(() => api.audit(), []);
  const [v, setV] = useState<AuditVerification | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const verify = async () => {
    setBusy(true); setError(''); setV(null);
    try { setV(await api.verifyAudit()); }
    catch (e) { setError(e instanceof Error ? e.message : t('errorTitle')); }
    finally { setBusy(false); }
  };
  return (
    <div className="stack-v">
      <div><h1>{t('auditTitle')}</h1><p className="muted">{t('auditNote')}</p></div>
      <div className="fx-row">
        <Button variant="primary" onClick={() => void verify()} disabled={busy}>{t(busy ? 'checking' : 'verifyChain')}</Button>
        <Button onClick={state.reload}>{t('refresh')}</Button>
        <span role="status">{v && <StatusBadge tone={v.ok ? 'ok' : 'crit'}>{v.ok ? t('chainOk', { n: v.count }) : t('chainBroken', { n: v.brokenAtSeq ?? '?', why: v.reason ?? '' })}</StatusBadge>}</span>
        {error && <span role="alert" style={{ color: 'var(--fx-crit)' }}>{error}</span>}
      </div>
      <Load state={state}>{({ events }) => <Panel title={t('latestEvents')} flush><DataTable label={t('latestEvents')} rows={events} columns={COLUMNS} rowKey={(e) => String(e.seq)} /></Panel>}</Load>
    </div>
  );
}
