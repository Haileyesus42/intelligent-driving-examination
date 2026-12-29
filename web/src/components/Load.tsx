import { useEffect, type ReactNode } from 'react';
import { StateView } from '../design/primitives';
import type { Loaded } from '../hooks';

/** Loading, error and offline states for the new screens. A failed load retries when the connection returns. */
export function Load<T>({ state, children }: { state: Loaded<T>; children: (d: T) => ReactNode }) {
  const { error, data, reload } = state;
  useEffect(() => {
    if (!error || data) return;
    window.addEventListener('online', reload);
    return () => window.removeEventListener('online', reload);
  }, [error, data, reload]);
  if (data) return <>{children(data)}</>;
  if (error) return <StateView state={navigator.onLine ? 'error' : 'offline'} detail={error} onRetry={reload} />;
  return <StateView state="loading" />;
}
