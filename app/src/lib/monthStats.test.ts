import { describe, expect, it } from 'vitest';
import { closeRate, summarizeMonth } from './monthStats';

describe('month stats', () => {
  it('works out the close rate', () => {
    expect(closeRate({ written: 4, sold: 1 })).toBe(25);
    expect(closeRate({ written: 0, sold: 0 })).toBeNull();
  });
  it('gives a rep only their own numbers', () => {
    const s = summarizeMonth([{ rep_id: 'me', rep_name: 'Tyler', written: 3, sold: 1, sold_total: 6840 }], 'me');
    expect(s.mine.sold_total).toBe(6840);
    expect(s.team).toBeNull();
  });
  it('totals the team for managers, with zeros when they sold nothing', () => {
    const s = summarizeMonth([{ rep_id: 'a', rep_name: 'A', written: 2, sold: 1, sold_total: 5000 }, { rep_id: 'b', rep_name: 'B', written: 1, sold: 1, sold_total: 2000 }], 'me');
    expect(s.mine.written).toBe(0);
    expect(s.team).toMatchObject({ written: 3, sold: 2, sold_total: 7000 });
    expect(s.others).toHaveLength(2);
  });
});
