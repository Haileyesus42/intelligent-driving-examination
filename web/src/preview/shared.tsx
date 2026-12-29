import type { ReactNode } from 'react';
import { StateView, StatusBadge, type Tone } from '../design/primitives';
import { STAGE_LABEL, STATE_LABEL } from '../format';
import type { Loaded } from '../hooks';
import type { SessionSummary } from '../types';

export function Load<T>({ state, children }: { state: Loaded<T>; children: (d: T) => ReactNode }) {
  if (state.data) return <>{children(state.data)}</>;
  if (state.error) return <StateView state={navigator.onLine ? 'error' : 'offline'} detail={state.error} onRetry={state.reload} />;
  return <StateView state="loading" />;
}

const STATE_TONE: Record<SessionSummary['state'], Tone> = { pass: 'ok', fail: 'crit', scoring: 'warn', invalid: 'neutral' };
export const ResultBadge = ({ s }: { s: SessionSummary }) => <StatusBadge tone={STATE_TONE[s.state]}>{STATE_LABEL[s.state]}</StatusBadge>;
export const isOpenStage = (stage: string | null): boolean => stage === 'review' || stage === 'challenged' || stage === 'escalated';
export const stageLabel = (stage: string): string => STAGE_LABEL[stage] ?? stage;
