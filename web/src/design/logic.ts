/** Pure logic behind the components, kept separate so it can be tested without a browser. */

/** 00:00.00 timecode, fine enough to show a single frame. Truncated so the display never runs ahead of the evidence. */
export function timecode(sec: number): string {
  const cs = Math.floor(Math.max(0, sec) * 100 + 1e-6);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(cs / 6000))}:${two(Math.floor(cs / 100) % 60)}.${two(cs % 100)}`;
}

export type SortDir = 'ascending' | 'descending';
export type Cell = string | number | null;
/** Stable sort. Missing values go last in both directions. */
export function sortBy<T>(rows: readonly T[], value: (r: T) => Cell, dir: SortDir): T[] {
  const sign = dir === 'ascending' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return sign * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true }));
  });
}

export const matches = (values: Cell[], query: string): boolean => {
  const q = query.trim().toLowerCase();
  return !q || values.some((v) => v !== null && String(v).toLowerCase().includes(q));
};

/** Row index after a navigation key, or null when the key is not one. */
export function nextRow(key: string, at: number, count: number): number | null {
  if (count === 0) return null;
  const to: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: count - 1, PageDown: at + 10, PageUp: at - 10 };
  return key in to ? Math.min(count - 1, Math.max(0, to[key]!)) : null;
}

export type PlayerCommand =
  | { type: 'toggle' }
  | { type: 'seekBy'; sec: number }
  | { type: 'event'; dir: 1 | -1 }
  | { type: 'rate'; dir: 1 | -1 }
  | { type: 'loop' };
/** One frame of the master clock. Real video will supply its own frame rate. */
export const FRAME_SEC = 1 / 25;
export const SHORTCUTS: [string, string][] = [
  ['Space / K', 'Play or pause'], [', and .', 'Back or forward one frame'], ['← →', 'Back or forward 5 seconds'],
  ['[ and ]', 'Previous or next event'], ['- and +', 'Slower or faster'], ['L', 'Loop around the selected event'],
];
export function commandFor(key: string): PlayerCommand | null {
  switch (key) {
    case ' ': case 'k': case 'K': return { type: 'toggle' };
    case ',': return { type: 'seekBy', sec: -FRAME_SEC };
    case '.': return { type: 'seekBy', sec: FRAME_SEC };
    case 'ArrowLeft': return { type: 'seekBy', sec: -5 };
    case 'ArrowRight': return { type: 'seekBy', sec: 5 };
    case '[': return { type: 'event', dir: -1 };
    case ']': return { type: 'event', dir: 1 };
    case '-': return { type: 'rate', dir: -1 };
    case '+': case '=': return { type: 'rate', dir: 1 };
    case 'l': case 'L': return { type: 'loop' };
    default: return null;
  }
}

export const RATES = [0.25, 0.5, 1, 2, 4, 8] as const;
export const stepRate = (rate: number, dir: 1 | -1): number =>
  RATES[Math.min(RATES.length - 1, Math.max(0, RATES.indexOf(rate as (typeof RATES)[number]) + dir))]!;

/** The next event strictly after (or before) `t`, or null at the ends. */
export function adjacentEvent(times: readonly number[], t: number, dir: 1 | -1): number | null {
  const s = [...times].sort((a, b) => a - b);
  const hit = dir === 1 ? s.find((x) => x > t + 0.05) : s.reverse().find((x) => x < t - 0.05);
  return hit ?? null;
}

/** Gives each timeline marker a row so that markers closer than `minGap` never cover each other. */
export function markerRows(times: readonly number[], minGap: number): number[] {
  const last: number[] = [], rows = new Array<number>(times.length);
  for (const i of times.map((_, n) => n).sort((a, b) => times[a]! - times[b]!)) {
    let row = 0;
    while (last[row] !== undefined && times[i]! - last[row]! < minGap) row++;
    last[row] = times[i]!;
    rows[i] = row;
  }
  return rows;
}

export type Agreement = { kind: 'agree' } | { kind: 'differ'; delta: number } | { kind: 'pending' };
/** Compares points deducted by the system with one assessor. `null` means not submitted, never zero. */
export function compare(system: number, assessor: number | null): Agreement {
  if (assessor === null) return { kind: 'pending' };
  return assessor === system ? { kind: 'agree' } : { kind: 'differ', delta: assessor - system };
}
export const hasDisagreement = (system: number, others: (number | null)[]): boolean => others.some((o) => compare(system, o).kind === 'differ');
