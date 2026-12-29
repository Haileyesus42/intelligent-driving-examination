import { useState } from 'react';
import { healthFlags } from '@fetena/shared';
import type { DeviceHealth } from '../types';
import { api } from '../api';
import { useAuth } from '../auth';
import { Async, Empty } from '../components/Common';
import { dateTimeOf } from '../format';
import { useLoad, useScrollToHash } from '../hooks';

export function DevicesPage() {
  const { user } = useAuth();
  const state = useLoad(() => api.devices(), []);
  const [error, setError] = useState('');
  useScrollToHash(!!state.data);
  const revoke = async (id: string, kit: string) => {
    if (!window.confirm(`Revoke ${kit}? It will no longer be able to upload.`)) return;
    try { await api.revokeDevice(id); setError(''); state.reload(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not revoke'); }
  };
  return (
    <>
      <div className="vh"><h1>Devices</h1><p>In-vehicle kits and their health.</p></div>
      <p className="err" role="alert">{error}</p>
      <Async state={state}>
        {({ devices }) => devices.length === 0 ? <Empty title="No devices registered">The seeded sessions are mock data. Register a kit to upload real tests.</Empty> : (
          <div className="card sc"><table className="stack">
            <thead><tr><th>Kit</th><th>ID</th><th>Status</th><th>Last upload contact</th><th>Health</th><th className="r">Sessions</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{devices.map((d) => (
              <tr key={d.id} id={d.id}>
                <td data-l="Kit"><b>{d.kit}</b></td><td data-l="ID"><code>{d.id}</code></td>
                <td data-l="Status"><span className={`st ${d.status === 'active' ? 'ok' : 'bad'}`}>{d.status === 'active' ? 'Active' : 'Revoked'}</span></td>
                <td data-l="Last seen">{d.lastSeenAt ? dateTimeOf(d.lastSeenAt) : 'Never'}</td>
                <td data-l="Health">{d.status !== 'active' ? '' : !d.health ? <span className="note">No report yet</span> : <HealthCell h={d.health} base={d.kit.startsWith('B-')} />}</td>
                <td className="r" data-l="Sessions">{d.sessions}</td>
                <td>{user?.role === 'manager' && d.status === 'active' && <button className="warn" style={{ minHeight: 36 }} onClick={() => void revoke(d.id, d.kit)}>Revoke</button>}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </Async>
    </>
  );
}

function HealthCell({ h, base }: { h: DeviceHealth; base: boolean }) {
  const flags = healthFlags(h, base);
  return (
    <div>
      <span className={`st ${flags.length ? 'bad' : 'ok'}`}>{flags.length ? 'Needs attention' : 'OK'}</span>
      <div className="note" style={{ marginTop: 4 }}>
        {base ? `${h.correctionClients ?? 0} car(s) connected · ${h.correctionBytesPerSec ?? 0} B/s` : `${h.camerasUp}/${h.camerasTotal} cameras · RTK ${h.rtkFixedPct ?? '–'}% · ${h.queued} queued${h.recording ? ' · recording' : ''}`}
        <br />{h.diskFreeGb} GB free{h.tempC !== undefined ? ` · ${h.tempC.toFixed(0)} °C` : ''}{h.batteryV !== undefined ? ` · ${h.batteryV.toFixed(1)} V` : ''}{h.network ? ` · ${h.network}` : ''} · v{h.softwareVersion}
      </div>
      {flags.length > 0 && <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: 12.5 }}>{flags.map((x) => <li key={x}>{x}</li>)}</ul>}
    </div>
  );
}
