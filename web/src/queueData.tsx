import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { buildQueue, type QueueData, type QueueItem } from './design/queue';

export interface Queue { items: QueueItem[]; failed: string[]; loading: boolean; updated: Date | null; count: number; reload: () => void }

/** Which lists each role may read. Asking for more would only earn a 403. */
const SOURCES: Record<string, (keyof QueueData)[]> = {
  manager: ['devices', 'appeals', 'requests', 'assessments'],
  auditor: ['devices', 'appeals', 'requests', 'assessments'],
  reviewer: ['appeals'],
  second_reviewer: ['appeals'],
  assessor: ['assessments'],
};
const FETCH: { [K in keyof QueueData]-?: () => Promise<NonNullable<QueueData[K]>> } = {
  appeals: async () => (await api.appeals()).appeals,
  requests: async () => (await api.candidateRequests()).requests,
  devices: async () => (await api.devices()).devices,
  assessments: async () => (await api.assessments()).assessments,
};
const NAMES: Record<keyof QueueData, string> = { appeals: 'Appeals', requests: 'Requests', devices: 'Kits', assessments: 'Assessments' };
const REFRESH_MS = 60_000;

/** Only the number is remembered, never the items: they can name candidates. */
function recentCount(key: string): number | null {
  try {
    const c = JSON.parse(sessionStorage.getItem(key) ?? 'null') as { count: number; at: number } | null;
    return c && Date.now() - c.at < REFRESH_MS ? c.count : null;
  } catch { return null; }
}

/**
 * Loads the queue and keeps what did load when one list fails. The server limits requests per minute,
 * so away from the queue page a count under a minute old is reused instead of fetching every list again.
 */
export function useQueueData(userId: string, role: string, showing: boolean): Queue {
  const key = `fetena-queue:${userId}`;
  const [state, setState] = useState<Omit<Queue, 'reload' | 'count'>>({ items: [], failed: [], loading: true, updated: null });
  const [count, setCount] = useState(() => recentCount(key) ?? 0);
  const [n, setN] = useState(0);
  const reload = useCallback(() => setN((x) => x + 1), []);
  useEffect(() => {
    if (n === 0 && !showing && recentCount(key) !== null) return;
    let live = true;
    const sources = SOURCES[role] ?? [];
    void Promise.allSettled(sources.map((s) => FETCH[s]())).then((results) => {
      if (!live) return;
      const data: QueueData = {};
      const failed: string[] = [];
      results.forEach((r, i) => {
        if (r.status === 'fulfilled') Object.assign(data, { [sources[i]!]: r.value });
        else failed.push(NAMES[sources[i]!]);
      });
      const items = buildQueue(role, data);
      const due = items.filter((i) => i.needsYou).length;
      sessionStorage.setItem(key, JSON.stringify({ count: due, at: Date.now() }));
      setCount(due);
      setState({ items, failed, loading: false, updated: new Date() });
    });
    return () => { live = false; };
    // `showing` only matters on the first load; opening the queue later calls reload().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, n]);
  useEffect(() => {
    const again = () => { if (!document.hidden) reload(); };
    const timer = window.setInterval(again, REFRESH_MS);
    document.addEventListener('visibilitychange', again);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', again); };
  }, [reload]);
  return { ...state, count, reload };
}
