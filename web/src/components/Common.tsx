import type { ReactNode } from 'react';
import type { Loaded } from '../hooks';
import { NotFound } from './NotFound';

/** Shows loading, error (with retry) and then children once data exists. */
export function Async<T>({ state, children }: { state: Loaded<T>; children: (d: T) => ReactNode }) {
  if (state.loading && !state.data) return <p className="note" role="status">Loading…</p>;
  if (state.error && !state.data && state.missing) return <NotFound detail={state.error} />;
  if (state.error && !state.data) {
    return (
      <div className="card" role="alert">
        <h2>Could not load this page</h2>
        <p className="err">{state.error}</p>
        <div className="row"><button onClick={state.reload}>Try again</button></div>
      </div>
    );
  }
  return <>{state.data && children(state.data)}</>;
}

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="card"><h2>{title}</h2><p className="note" style={{ marginTop: 6 }}>{children}</p></div>
);
