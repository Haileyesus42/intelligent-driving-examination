import { describe, expect, it } from 'vitest';
import { verifyAudit } from '../audit.js';
import { openDb } from '../db.js';
import { SESSIONS } from './data.js';
import { driveFor } from './observations.js';
import { historySessions } from './history.js';
import { seedDatabase } from './run.js';

const all = [...SESSIONS, ...historySessions().map((h) => h.seed)].filter((s) => s.state === 'pass' || s.state === 'fail');

describe('simulated drives', () => {
  it('show exactly the faults recorded against them', async () => {
    const { measure } = await import('./drive.js');
    for (const s of all) {
      const m = measure(driveFor(s).telemetry);
      const has = (k: string) => (s.faults as string[]).includes(k);
      const why = `${s.id} ${s.faults.join(',')} ${JSON.stringify(m)}`;
      expect(m.rollbackCm > 30, why).toBe(has('ROLLBACK'));
      expect(m.topSpeedKmh > 20, why).toBe(has('SPEED'));
      expect(m.peakBrakeG > 0.3, why).toBe(has('HARSH'));
      expect(m.scurveOverCm > 0, why).toBe(has('SCURVE'));
      expect(m.kerbCm > 40, why).toBe(has('KERB'));
    }
  });

  it('stop when stalled, and never jump or exceed what a car can do', () => {
    for (const s of all) {
      const { samples } = driveFor(s).telemetry;
      expect(Math.abs(samples[118.5 * 4]![4]!) < 1, `${s.id} stall`).toBe((s.faults as string[]).includes('STALL'));
      for (let i = 1; i < samples.length; i++) {
        const a = samples[i - 1]!, b = samples[i]!;
        expect(Math.hypot(b[1]! - a[1]!, b[2]! - a[2]!)).toBeLessThan(2.2);
        expect(Math.abs(b[5]!)).toBeLessThan(0.6);
      }
    }
  });

  it('differ between candidates and are the same every time', () => {
    const [a, b] = [all[0]!, all[1]!];
    expect(driveFor(a).telemetry).toEqual(driveFor(a).telemetry);
    expect(driveFor(a).telemetry).not.toEqual(driveFor(b).telemetry);
  });
});

describe('mock history', () => {
  it('fills the other pages and leaves the audit chain intact', () => {
    const db = openDb(':memory:');
    seedDatabase(db, { history: true });
    const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
    expect([count('sessions'), count('devices'), count('appeals'), count('candidate_requests'), count('assessments')]).toEqual([26, 4, 3, 2, 3]);
    expect(verifyAudit(db).ok).toBe(true);
    db.close();
  });
});
