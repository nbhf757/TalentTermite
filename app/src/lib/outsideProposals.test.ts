import { describe, expect, it } from 'vitest';
import { outsideAge, summarizeOutside, type OutsideRow } from './outsideProposals';

const row = (source: OutsideRow['source'], id: string, sent: string | null, amount: number | null): OutsideRow =>
  ({ source, external_id: id, customer: id, address: null, rep: null, amount, sent_at: sent, status: null, url: null, synced_at: '2026-12-14T10:00:00Z' });
const now = new Date('2026-12-14T15:00:00Z');

describe('outside proposals', () => {
  it('sorts oldest first (unknown dates last) and totals by source', () => {
    const s = summarizeOutside([row('arcsite', 'c', null, 100), row('smarterlaunch', 'a', '2026-12-01', 5000), row('smarterlaunch', 'b', '2026-10-01', 2000)], now);
    expect(s.rows.map(r => r.external_id)).toEqual(['b', 'a', 'c']);
    expect(s.smarterlaunch).toEqual({ count: 2, value: 7000, stale: 1 });
    expect(s.arcsite).toEqual({ count: 1, value: 100, stale: 0 });
  });
  it('counts days open', () => {
    expect(outsideAge({ sent_at: '2026-12-04' }, now)).toBe(10);
    expect(outsideAge({ sent_at: null }, now)).toBe(0);
  });
});
