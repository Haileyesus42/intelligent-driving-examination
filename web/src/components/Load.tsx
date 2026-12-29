import { useEffect, type ReactNode } from 'react';
import { NotFound } from './NotFound';
import { StateView } from '../design/primitives';
import type { Loaded } from '../hooks';

/** Loading, error and offline states for the new screens. A failed load retries when the connection returns. */
export function Load<T>({ state, children }: { state: Loaded<T>; children: (d: T) => ReactNode }) {
  const { error, missing, data, reload } = state;
  useEffect(() => {
    if (!error || data) return;
    window.addEventListener('online', reload);
    return () => window.removeEventListener('online', reload);
  }, [error, data, reload]);
  if (data) return <>{children(data)}</>;
  // Trying again cannot help with a record that is not there.
  if (error && missing) return <NotFound detail={error} />;
  if (error) return <StateView state={navigator.onLine ? 'error' : 'offline'} detail={error} onRetry={reload} />;
  return <StateView state="loading" />;
}
