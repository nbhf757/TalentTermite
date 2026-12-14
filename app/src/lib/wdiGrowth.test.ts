import { describe, expect, it } from 'vitest';
import { change, monthPairs, ytd, type Growth } from './wdiGrowth';

const g = (today: string, months: [string, number, number?][]): Growth => ({
  today, data_from: '2024-01-02', agents_12: 0, agents_prior_12: 0, repeat_12: 0, repeat_prior_12: 0, top: [], lost: [], flags_checked_through: null,
  months: months.map(([month, wdis, new_agents]) => ({ month, wdis, specials: 0, untagged: 0, agents: 0, new_agents: new_agents ?? 0 })),
});

describe('wdi growth', () => {
  it('change is null with nothing to compare against', () => {
    expect(change(5, 0)).toBeNull();
    expect(change(110, 100)).toBe(10);
    expect(change(90, 100)).toBe(-10);
  });
  it('year to date pro-rates last year\'s current month by day of month', () => {
    const r = ytd(g('2026-03-15', [['2025-01', 100], ['2025-02', 100], ['2025-03', 62], ['2026-01', 110], ['2026-02', 90], ['2026-03', 40]]), 'wdis');
    expect(r.now).toBe(240);
    expect(r.before).toBe(230); // 100 + 100 + 62 * 15/31
    expect(r.pct).toBe(4);
  });
  it('month pairs cover all 12 months and mark the current one partial', () => {
    const p = monthPairs(g('2026-03-15', [['2025-03', 62], ['2026-03', 40]]));
    expect(p).toHaveLength(12);
    expect(p.filter(x => x.started)).toHaveLength(3);
    expect(p[2]).toMatchObject({ partial: true, cur: { wdis: 40 }, ly: { wdis: 62 } });
    expect(p[3].cur.wdis).toBe(0);
  });
});
