import { StatusBadge, type Tone } from '../design/primitives';
import { STATE_LABEL } from '../format';
import type { SessionSummary } from '../types';

const STATE_TONE: Record<SessionSummary['state'], Tone> = { pass: 'neutral', fail: 'crit', scoring: 'warn', invalid: 'neutral' };
export const ResultBadge = ({ s }: { s: SessionSummary }) => <StatusBadge tone={STATE_TONE[s.state]}>{STATE_LABEL[s.state]}</StatusBadge>;
export const isOpenStage = (stage: string | null): boolean => stage === 'review' || stage === 'challenged' || stage === 'escalated';
