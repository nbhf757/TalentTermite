import { describe, expect, it } from 'vitest';
import { bonusLines, gaugePos, zoneFor, type BonusRow, type BonusRules } from './pestBonus';

const r: BonusRules = { pct: 19, rate: 20, ot_after: 40, ot_mult: 1.5, target: 135, low: 120, high: 160, rush: 180 };
const row = (o: Partial<BonusRow>): BonusRow => ({ tech: 'Dylan Wright', week: '2026-12-14', current: true, production: 6745, hours: 45,
  hours_src: 'estimate', days: 5, per_hour: 150, wages: 950, cap: 1282, bonus: 332, short: 0, goal_hours: 50, on_bonus: true, ...o });

describe('pest bonus', () => {
  it('Goldilocks zones', () => {
    expect(zoneFor(null, r).key).toBe('none');
    expect(zoneFor(110, r).key).toBe('slow');
    expect(zoneFor(90, r).key).toBe('crawl'); // red on both ends (Nathan 2026-12-16)
    expect(zoneFor(135, r).key).toBe('sweet');
    expect(zoneFor(160, r).key).toBe('sweet');
    expect(zoneFor(170, r).key).toBe('fast');
    expect(zoneFor(200, r).key).toBe('rush');
  });
  it('gauge puts the bubble on the scale', () => {
    expect(gaugePos(50, r)).toBe(2);
    expect(gaugePos(500, r)).toBe(98);
    expect(gaugePos(140, r)).toBe(50);
  });
  it('explains the bonus like the tracker (Dylan week of 2/10: $6,745 on 45 h = $332)', () => {
    const l = bonusLines(row({}), r);
    expect(l[0]).toBe('19% of $6,745 production = $1,282');
    expect(l[1]).toContain('5.0 h overtime at 1.5x');
    expect(l[2]).toBe('= $332 bonus');
    expect(bonusLines(row({ bonus: 0, short: -117 }), r)[2]).toBe('= no bonus yet ($117 short)');
  });
});
