import { healthFlags } from '@fetena/shared';
import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Load } from '../components/Load';
import { DataTable, type Column } from '../design/DataTable';
import { Button, Panel, StateView, StatusBadge } from '../design/primitives';
import { t } from '../design/strings';
import { dateTimeOf } from '../format';
import { useLoad, useScrollToHash } from '../hooks';
import type { Device, DeviceHealth } from '../types';

const isBase = (d: Device) => d.kit.startsWith('B-');
const healthWord = (d: Device) => (d.status !== 'active' ? '' : !d.health ? t('noReport') : healthFlags(d.health, isBase(d)).length ? t('needsAttention') : t('healthy'));

export function DevicesPage() {
  const { user } = useAuth();
  const state = useLoad(() => api.devices(), []);
  const [error, setError] = useState('');
  useScrollToHash(!!state.data);
  const revoke = async (id: string, kit: string) => {
    if (!window.confirm(t('revokeConfirm', { kit }))) return;
    try { await api.revokeDevice(id); setError(''); state.reload(); } catch (e) { setError(e instanceof Error ? e.message : t('errorTitle')); }
  };
  const columns: Column<Device>[] = [
    { key: 'kit', label: t('colKit'), value: (d) => d.kit, render: (d) => <b>{d.kit}</b> },
    { key: 'id', label: t('colId'), value: (d) => d.id, render: (d) => <span className="mono">{d.id}</span> },
    { key: 'status', label: t('colStatus'), value: (d) => d.status, render: (d) => <StatusBadge tone={d.status === 'active' ? 'ok' : 'neutral'}>{t(d.status === 'active' ? 'active' : 'revoked')}</StatusBadge> },
    { key: 'seen', label: t('colSeen'), value: (d) => d.lastSeenAt, render: (d) => <span className="mono">{d.lastSeenAt ? dateTimeOf(d.lastSeenAt) : t('never')}</span> },
    { key: 'health', label: t('colHealth'), value: healthWord, render: (d) => (d.status !== 'active' ? '—' : !d.health ? <span className="muted">{t('noReport')}</span> : <Health h={d.health} base={isBase(d)} />) },
    { key: 'sessions', label: t('colSessions'), value: (d) => d.sessions, numeric: true },
    ...(user?.role === 'manager' ? [{ key: 'act', label: t('colActions'), value: () => '', render: (d: Device) => (d.status === 'active' ? <Button variant="danger" onClick={() => void revoke(d.id, d.kit)}>{t('revoke')}</Button> : '—') }] : []),
  ];
  return (
    <div className="stack-v">
      <div><h1>{t('devicesTitle')}</h1><p className="muted">{t('devicesNote')}</p></div>
      {error && <span role="alert" style={{ color: 'var(--fx-crit)' }}>{error}</span>}
      <Load state={state}>
        {({ devices }) => devices.length === 0 ? <StateView state="empty" title={t('noDevices')} detail={t('noDevicesWhy')} />
          : <Panel title={t('devicesTitle')} flush><DataTable anchors label={t('devicesTitle')} rows={devices} columns={columns} rowKey={(d) => d.id} /></Panel>}
      </Load>
    </div>
  );
}

function Health({ h, base }: { h: DeviceHealth; base: boolean }) {
  const flags = healthFlags(h, base);
  return (
    <div className="health">
      <StatusBadge tone={flags.length ? 'warn' : 'ok'}>{t(flags.length ? 'needsAttention' : 'healthy')}</StatusBadge>
      <div className="muted">
        {base ? `${h.correctionClients ?? 0} car(s) connected · ${h.correctionBytesPerSec ?? 0} B/s` : `${h.camerasUp}/${h.camerasTotal} cameras · RTK ${h.rtkFixedPct ?? '–'}% · ${h.queued} queued${h.recording ? ' · recording' : ''}`}
        <br />{h.diskFreeGb} GB free{h.tempC !== undefined ? ` · ${h.tempC.toFixed(0)} °C` : ''}{h.batteryV !== undefined ? ` · ${h.batteryV.toFixed(1)} V` : ''}{h.network ? ` · ${h.network}` : ''} · v{h.softwareVersion}
      </div>
      {flags.length > 0 && <ul>{flags.map((x) => <li key={x}>{x}</li>)}</ul>}
    </div>
  );
}
