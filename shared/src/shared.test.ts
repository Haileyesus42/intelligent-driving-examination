import { healthFlags } from './health.js';
import { describe, expect, it } from 'vitest';
import { scoreSession, transition, challenge, DomainError, type Appeal, type Fault, type RuleSet } from './index.js';

const rules: RuleSet = {
  id: 'ET-PRACTICAL-B',
  version: '2027.1',
  passMark: 70,
  failOn: ['critical'],
  domains: [
    { id: 'control', name: 'Control', max: 50 },
    { id: 'position', name: 'Position', max: 50 },
  ],
};

const fault = (over: Partial<Fault> = {}): Fault => ({
  id: 1, ruleId: 'SCURVE_BOUNDARY', domain: 'position', severity: 'serious', points: 10, timeSec: 251,
  title: 't', measurement: '18 cm', limit: '0 cm', source: 's', confidence: 0.96, tip: '', status: 'confirmed',
  toleranceCm: 0,
  measurements: [
    { source: 'RTK GPS', valueCm: 18, quality: 'RTK fixed', used: true },
    { source: 'Right camera', valueCm: 16, quality: 'sharpness 0.93', used: true },
  ],
  ...over,
});

const appeal = (over: Partial<Appeal> = {}): Appeal => ({
  id: 'A-1', sessionId: 'S-1', stage: 'review', faultId: 1, reviewerId: 'r1', secondReviewerId: 'f1', override: null, ...over,
});

describe('scoring', () => {
  it('counts only confirmed faults', () => {
    const r = scoreSession(rules, [fault(), fault({ id: 2, points: 3, domain: 'control', status: 'overturned_auto' })]);
    expect(r.total).toBe(90);
    expect(r.passed).toBe(true);
    expect(r.byDomain.find((d) => d.id === 'position')?.earned).toBe(40);
  });
  it('fails below the pass mark', () => {
    const r = scoreSession(rules, [fault({ points: 20 }), fault({ id: 2, points: 15, domain: 'control' })]);
    expect(r.total).toBe(65);
    expect(r.passed).toBe(false);
  });
  it('fails on a critical fault even with a high score', () => {
    const r = scoreSession(rules, [fault({ severity: 'critical', points: 0 })]);
    expect(r.total).toBe(100);
    expect(r.failedByFault).toBe(true);
    expect(r.passed).toBe(false);
  });
  it('is deterministic', () => {
    const f = [fault(), fault({ id: 2, points: 3 })];
    expect(scoreSession(rules, f)).toEqual(scoreSession(rules, f));
  });
  it('never goes below zero in a domain', () => {
    const r = scoreSession(rules, [fault({ points: 80 })]);
    expect(r.byDomain.find((d) => d.id === 'position')?.earned).toBe(0);
  });
});

describe('appeal rules', () => {
  const reviewer = { id: 'r1', role: 'reviewer' as const };
  const second = { id: 'f1', role: 'second_reviewer' as const };
  const propose = { type: 'propose' as const, reasonCode: 'measurement' as const, cite: 'Right camera, 4:11', text: 'The wheel looks inside the line on the right camera.' };

  it('a proposed override needs an AI objection and does not overturn the fault', () => {
    const t = transition(appeal(), fault(), propose, reviewer);
    expect(t.stage).toBe('challenged');
    expect(t.overturnFault).toBe(false);
    expect(t.appeal.override?.objection).toMatch(/agree within 2 cm/);
  });
  it('rejects a short argument', () => {
    expect(() => transition(appeal(), fault(), { ...propose, text: 'no' }, reviewer)).toThrowError(DomainError);
  });
  it('the reviewer cannot approve their own override', () => {
    const challenged = appeal({ stage: 'challenged' });
    expect(() => transition(challenged, fault(), { type: 'second_decide', decision: 'approve' }, reviewer)).toThrowError(/second reviewer/);
  });
  it('only the escalated second reviewer, and not the first reviewer, can approve', () => {
    const esc = appeal({ stage: 'escalated' });
    expect(() => transition(esc, fault(), { type: 'second_decide', decision: 'approve' }, { id: 'other', role: 'second_reviewer' })).toThrowError(/different second reviewer/);
    expect(() => transition(appeal({ stage: 'escalated', secondReviewerId: 'r1' }), fault(), { type: 'second_decide', decision: 'approve' }, { id: 'r1', role: 'second_reviewer' })).toThrowError(/different person/);
    const ok = transition(esc, fault(), { type: 'second_decide', decision: 'approve' }, second);
    expect(ok.stage).toBe('approved');
    expect(ok.overturnFault).toBe(true);
  });
  it('rejection keeps the fault', () => {
    const t = transition(appeal({ stage: 'escalated' }), fault(), { type: 'second_decide', decision: 'reject' }, second);
    expect(t.stage).toBe('rejected');
    expect(t.overturnFault).toBe(false);
  });
  it('rejects actions at the wrong stage and by the wrong role', () => {
    expect(() => transition(appeal(), fault(), { type: 'escalate' }, reviewer)).toThrowError(/no proposed override/);
    expect(() => transition(appeal({ stage: 'upheld' }), fault(), propose, reviewer)).toThrowError(DomainError);
    expect(() => transition(appeal(), fault(), { type: 'uphold' }, { id: 'm1', role: 'manager' })).toThrowError(/assigned reviewer/);
  });
  it('withdrawing keeps the fault', () => {
    const t = transition(appeal({ stage: 'challenged' }), fault(), { type: 'withdraw' }, reviewer);
    expect(t.stage).toBe('upheld');
    expect(t.overturnFault).toBe(false);
  });
});

describe('challenger', () => {
  it('flags sources that disagree', () => {
    const f = fault({ measurements: [{ source: 'RTK GPS', valueCm: 18, quality: 'fixed', used: true }, { source: 'Right camera', valueCm: 9, quality: 'blurred', used: true }] });
    expect(challenge(f, 'measurement')).toMatch(/differ by 9 cm/);
  });
  it('cites the rule tolerance', () => {
    expect(challenge(fault(), 'rule')).toMatch(/tolerance of 0 cm/);
  });
  it('asks for evidence when none is given', () => {
    expect(challenge(fault(), 'other')).toMatch(/Cite a camera/);
  });
});

describe('healthFlags', () => {
  const now = Date.parse('2027-02-01T10:00:00Z');
  const ok = { at: '2027-02-01T09:59:00Z', diskFreeGb: 300, diskTotalGb: 476, camerasUp: 6, camerasTotal: 6, queued: 0, tempC: 45, batteryV: 12.8 };
  it('is quiet for a healthy kit', () => expect(healthFlags(ok, false, now)).toEqual([]));
  it('flags each problem in plain words', () => {
    const f = healthFlags({ ...ok, at: '2027-02-01T09:30:00Z', diskFreeGb: 20, camerasUp: 4, queued: 5, tempC: 78, batteryV: 11.2 }, false, now);
    expect(f).toEqual(['No report for 30 min', 'Disk almost full', '2 camera(s) down', 'Hot (78 °C)', 'Low battery (11.2 V)', '5 tests waiting to upload']);
  });
  it('does not blame a base station for cameras or a queue, but for silent corrections', () => {
    expect(healthFlags({ ...ok, camerasUp: 0, camerasTotal: 0, queued: 9 }, true, now)).toEqual([]);
    expect(healthFlags({ ...ok, correctionBytesPerSec: 0 }, true, now)).toEqual(['Base is not sending corrections']);
  });
  it('treats exactly 10% free as fine and 5 minutes as fresh', () => {
    expect(healthFlags({ ...ok, diskFreeGb: 47.6, at: '2027-02-01T09:55:00Z' }, false, now)).toEqual([]);
  });
});
