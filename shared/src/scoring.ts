import type { Fault, RuleSet, ScoreResult } from './domain.js';

/**
 * Pure scoring function. Only confirmed faults cost points.
 * A pass needs: total >= pass mark AND no confirmed fault of a fail-on severity.
 * The same inputs always give the same result, so any result can be re-scored from stored evidence.
 */
export function scoreSession(rules: RuleSet, faults: readonly Fault[]): ScoreResult {
  const live = faults.filter((f) => f.status === 'confirmed');
  const byDomain = rules.domains.map((d) => {
    const deducted = live.filter((f) => f.domain === d.id).reduce((a, f) => a + f.points, 0);
    return { ...d, deducted, earned: Math.max(0, d.max - deducted) };
  });
  const total = byDomain.reduce((a, d) => a + d.earned, 0);
  const failedByFault = live.some((f) => rules.failOn.includes(f.severity));
  return { total, passed: total >= rules.passMark && !failedByFault, failedByFault, byDomain };
}
