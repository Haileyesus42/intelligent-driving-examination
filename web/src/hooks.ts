import { useCallback, useEffect, useState } from 'react';
import { ApiError } from './api';

export interface Loaded<T> { data: T | null; error: string | null; missing: boolean; loading: boolean; reload: () => void }

/** Loads data once per key and exposes loading/error state so every page handles all three states. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [n, setN] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);
  useEffect(() => {
    let live = true;
    setLoading(true);
    run()
      .then((d) => { if (live) { setData(d); setError(null); setMissing(false); } })
      .catch((e: unknown) => { if (!live) return; setError(e instanceof Error ? e.message : 'Something went wrong'); setMissing(e instanceof ApiError && e.code === 'not_found'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [run, n]);
  return { data, error, missing, loading, reload: () => setN((x) => x + 1) };
}

/** Scrolls to the item named in the address once the list has loaded. */
export function useScrollToHash(ready: boolean): void {
  useEffect(() => { if (ready) document.getElementById(window.location.hash.slice(1))?.scrollIntoView(); }, [ready]);
}
