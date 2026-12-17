import { describe, expect, it } from 'vitest';
import { checks, tierPay, waitingRisk, type BonusData } from './crewBonus';

const tiers = [
  { pct: 20, compliance: 100, callback_lt: 5, mh_or: 200, mh_min: 225 },
  { pct: 15, compliance: 100, callback_lt: 5, mh_or: 200 },
  { pct: 10, compliance: 95, callback_lt: 10, mh_or: 200 },
  { pct: 5, compliance: 85, callback_lt: 12, mh_or: 185 }];
const base = {
  crew: 'Damage Control', month: '2026-12-01', through: '2026-12-16', today: '2026-12-16', boss: false,
  rules: { lead_production_pct: 3, checkin_tolerance_min: 15, hours_cap_week: 50, callback_months: 6, tiers },
  production: 58878, jobs: 40, production_bonus: 1766.34, man_hours: 268.6, man_hours_payroll: 0, man_hours_gps: 268.6,
  crew_days: 11, headcount: 3, hours_per_week: 39.2, per_man_hour: 219,
  callbacks: 0, callbacks_waiting: 6, callback_rate: 0, callback_list: [],
  compliance: 85, compliance_ok: 34, compliance_graded: 40, compliance_no_gps: 11, compliance_misses: [],
  tier: tiers[3], next: tiers[2], tier_bonus: 88.32 } satisfies BonusData;

describe('crew bonus checks', () => {
  it('says how many perfect check-ins reach 95%', () => {
    const c = checks(base, tiers[2]).find(x => x.key === 'checkin')!;
    expect(c.ok).toBe(false);
    // (0.95*40 - 34) / 0.05 = 80 perfect jobs, but only ~49 left (51 jobs / 11 days x 11 weekdays Dec 17-31)
    expect(c.outThisMonth).toBe(true);
    expect(c.howTo).toContain('80 perfect jobs');
    expect(checks({ ...base, compliance: 90, compliance_ok: 36 }, tiers[2]).find(x => x.key === 'checkin')!.howTo).toContain('next 40 jobs');
  });
  it('rules out a 100% tier for the month after a miss', () => {
    expect(checks(base, tiers[1]).find(x => x.key === 'checkin')!.outThisMonth).toBe(true);
  });
  it('hours under the cap pass pace without $/man-hour, but 20% needs $225', () => {
    expect(checks(base, tiers[2]).find(x => x.key === 'pace')!.ok).toBe(true);
    const p = checks(base, tiers[0]).find(x => x.key === 'pace')!;
    expect(p.ok).toBe(false);
    expect(p.howTo).toContain('$1,557'); // 225 * 268.6 - 58,878
  });
  it('callback allowance at today\'s job count', () => {
    expect(checks(base, tiers[2]).find(x => x.key === 'callbacks')!.howTo).toContain('3 more'); // 3/40 = 7.5% < 10%, 4/40 = 10%
  });
  it('waiting callbacks would knock the crew out of every tier', () => {
    expect(waitingRisk(base)).toEqual({ rate: 15, tier: null });
  });
  it('tier pay = tier % of the 3% production bonus', () => {
    expect(tierPay({ ...base, production: 116531 }, tiers[3])).toBeCloseTo(174.80, 1);
  });
});
