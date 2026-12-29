import { describe, expect, it } from 'vitest';
import { adjacentEvent, commandFor, compare, hasDisagreement, markerRows, matches, nextRow, sortBy, stepRate, timecode } from './logic';

describe('design logic', () => {
  it('formats timecodes without rounding forward', () => {
    expect(timecode(0)).toBe('00:00.00');
    expect(timecode(59.999)).toBe('00:59.99');
    expect(timecode(251.3)).toBe('04:11.30');
    expect(timecode(5.04)).toBe('00:05.04');
    expect(timecode(-4)).toBe('00:00.00');
  });
  it('sorts numerically and keeps missing values last both ways', () => {
    const v = (x: number | null) => x;
    expect(sortBy([10, null, 2], v, 'ascending')).toEqual([2, 10, null]);
    expect(sortBy([10, null, 2], v, 'descending')).toEqual([10, 2, null]);
  });
  it('filters across cells, ignoring case', () => {
    expect(matches(['S-0418', 'Pass', null], 'pass')).toBe(true);
    expect(matches(['S-0418'], 'fail')).toBe(false);
    expect(matches([null], '  ')).toBe(true);
  });
  it('moves the table cursor within bounds', () => {
    expect(nextRow('ArrowUp', 0, 5)).toBe(0);
    expect(nextRow('End', 0, 5)).toBe(4);
    expect(nextRow('a', 0, 5)).toBeNull();
    expect(nextRow('ArrowDown', 0, 0)).toBeNull();
  });
  it('maps player keys and clamps speed', () => {
    expect(commandFor(' ')).toEqual({ type: 'toggle' });
    expect(commandFor('Tab')).toBeNull();
    expect(stepRate(8, 1)).toBe(8);
    expect(stepRate(1, -1)).toBe(0.5);
  });
  it('jumps between events', () => {
    expect(adjacentEvent([60, 41], 41, 1)).toBe(60);
    expect(adjacentEvent([60, 41], 41, -1)).toBeNull();
  });
  it('puts crowded markers on separate rows', () => {
    expect(markerRows([10, 12, 40, 11], 5)).toEqual([0, 2, 0, 1]);
    expect(markerRows([10, 20], 5)).toEqual([0, 0]);
  });
  it('never treats an unsubmitted score as agreement', () => {
    expect(compare(3, null)).toEqual({ kind: 'pending' });
    expect(compare(3, 0)).toEqual({ kind: 'differ', delta: -3 });
    expect(hasDisagreement(3, [3, null])).toBe(false);
  });
});
