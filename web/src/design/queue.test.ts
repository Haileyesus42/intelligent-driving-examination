import { describe, expect, it } from 'vitest';
import type { AppealListItem, CandidateRequestRow } from '../types';
import { ageOf, buildQueue } from './queue';

const appeal = (id: string, stage: AppealListItem['stage']) => ({ id, stage, faultId: 4, session: { id: 'S-0418' } }) as AppealListItem;
const request = (id: number, status: 'open' | 'closed', createdAt: string) => ({ id, status, createdAt, kind: 'delete_data', sessionId: 'S-0402' }) as CandidateRequestRow;

describe('buildQueue', () => {
  const appeals = [appeal('A-0094', 'escalated'), appeal('A-0093', 'review'), appeal('A-0080', 'upheld')];

  it('puts only a reviewer’s own next actions under "needs you"', () => {
    expect(buildQueue('reviewer', { appeals }).filter((i) => i.needsYou).map((i) => i.key)).toEqual(['appeal:A-0093']);
    expect(buildQueue('second_reviewer', { appeals }).filter((i) => i.needsYou).map((i) => i.key)).toEqual(['appeal:A-0094']);
    expect(buildQueue('manager', { appeals }).some((i) => i.needsYou)).toBe(false);
  });

  it('keeps decided appeals as closed items', () => {
    expect(buildQueue('manager', { appeals }).filter((i) => i.closed).map((i) => i.key)).toEqual(['appeal:A-0080']);
  });

  it('orders requests oldest first and leaves auditors nothing to decide', () => {
    const requests = [request(2, 'open', '2027-02-02T00:00:00Z'), request(1, 'open', '2027-02-01T00:00:00Z')];
    expect(buildQueue('manager', { requests }).map((i) => [i.key, i.needsYou])).toEqual([['request:1', true], ['request:2', true]]);
    expect(buildQueue('auditor', { requests }).some((i) => i.needsYou)).toBe(false);
  });

  it('describes age in hours, then days', () => {
    const now = Date.parse('2027-02-03T12:00:00Z');
    expect(ageOf('2027-02-03T11:30:00Z', now)).toBe('under 1 h old');
    expect(ageOf('2027-02-03T09:00:00Z', now)).toBe('3 h old');
    expect(ageOf('2027-02-01T09:00:00Z', now)).toBe('2 d old');
  });
});
