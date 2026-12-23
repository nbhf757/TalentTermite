import { describe, expect, it } from 'vitest';
import type { BookItem, PriceBook } from './priceBook';
import { emptyWork, workIsSellable, type Work } from '../screens/WorkScreen';

const item = { id: 'a', section: 'foundation', name: 'Test work', unit: 'lump', qty_source: null, waste_factor: 1, unit_price: 1000, min_price: null, initial_price: null } as unknown as BookItem;
const book = { items: [item] } as unknown as PriceBook;
const totals = {} as never;
const work = (p: Partial<Work>): Work => ({ ...emptyWork(), lines: [{ key: 'k', itemId: 'a', qty: 1 }] as Work['lines'], ...p });

describe('discounts over 10% need an approver, then can be sent (Nathan 2026-12-23)', () => {
  it('military plus an incentive', () => {
    expect(workIsSellable(work({ military: true, discountPct: 10 }), book, totals).problems).toEqual([]);
    expect(workIsSellable(work({ military: true, discountPct: 15 }), book, totals).problems).toEqual(['Choose who approved the 15% discount.']);
    const ok = workIsSellable(work({ military: true, discountPct: 15, approver: 'John Tessier' }), book, totals);
    expect(ok.problems).toEqual([]);
    expect(ok.quote.total).toBe(850);
  });
  it('without military', () => {
    expect(workIsSellable(work({ discountPct: 12 }), book, totals).problems).toHaveLength(1);
    expect(workIsSellable(work({ discountPct: 12, approver: 'Nathan Bullock' }), book, totals).problems).toEqual([]);
  });
});
