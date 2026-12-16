import { describe, expect, it } from 'vitest';
import { dialArc, dialPoint, money, paceGoal, projected, tankShare, tankWeeks, vsPace } from './ownerHome';

const m = { start: '2026-12-01', goal: 567000, done: 300000, workdays: 23, workdays_done: 12, last_year: 476000 };

describe('owner home', () => {
  it('works out the pace from workdays', () => {
    expect(Math.round(paceGoal(m))).toBe(295826);
    expect(Math.round(vsPace(m))).toBe(4174);
    expect(projected(m)).toBe(575000);
  });
  it('fills the gas tank in weeks of work, full at 4', () => {
    const b = { amount: 190000, jobs: 30, oldest: null, week_goal: 95000 };
    expect(tankWeeks(b)).toBe(2);
    expect(tankShare(b)).toBe(0.5);
    expect(tankShare({ ...b, amount: 900000 })).toBe(1);
  });
  it('draws the dial from lower left round to lower right', () => {
    const [x0, y0] = dialPoint(0, 80), [x1, y1] = dialPoint(1, 80);
    expect(x0).toBeLessThan(100); expect(y0).toBeGreaterThan(100);
    expect(x1).toBeGreaterThan(100); expect(y1).toBeGreaterThan(100);
    expect(dialArc(0, 1, 80)).toContain(' 1 1 ');
    expect(dialArc(0, 0.3, 80)).toContain(' 0 1 ');
  });
  it('formats money', () => {
    expect(money(567000, true)).toBe('$567K');
    expect(money(29845, true)).toBe('$29.8K');
    expect(money(1234.4)).toBe('$1,234');
  });
});
