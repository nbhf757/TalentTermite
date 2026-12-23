import { describe, expect, it } from 'vitest';
import type { BookItem, PriceBook } from './priceBook';
import { bookFor } from './priceBook';
import { realEstateOnlyBarrier, TAPED_BARRIER, withTapedBarrier } from './variants';
import { workIsSellable, type Work } from '../screens/WorkScreen';

const STAKED = 'Vapor Barrier (10 mil), staked';
const item = (id: string, name: string, unit_price: number) =>
  ({ id, name, unit_price, unit: 'sf', section: 'moisture', qty_source: 'manual', waste_factor: 1 }) as unknown as BookItem;
const raw: PriceBook = { source: 'live', loadedAt: null, items: [
  item('s', STAKED, 1.55), item('t', TAPED_BARRIER, 1.65), item('45', 'Vapor Barrier (45 mil), taped seams', 3.6),
  item('i', 'Vapor Barrier Install Only', 1.25), item('r', 'Vapor Barrier Removal Only', 0.75),
] };
const nameOf = (id: string) => raw.items.find(i => i.id === id)?.name;
const totals = { perimeterLf: 0, interiorSf: 0, atticSf: 0, exteriorLf: 0, counts: {} } as never;
const problems = (itemId: string, realEstate: boolean) =>
  workIsSellable({ lines: [{ key: 'k', itemId, qty: 1000 }], discountPct: 0, approver: '', down: {}, closing: realEstate } as Work, bookFor(raw, realEstate), totals).problems;

describe('homeowners only get taped seams (Nathan 2026-12-23)', () => {
  it('knows which barriers are real estate only', () => {
    expect(raw.items.filter(i => realEstateOnlyBarrier(i.name)).map(i => i.id)).toEqual(['s', 'i']);
  });
  it('blocks a homeowner proposal with an untaped barrier, not a taped one or a removal', () => {
    expect(problems('s', false).join()).toContain('taped seams');
    expect(problems('i', false).join()).toContain('taped seams');
    for (const ok of ['t', '45', 'r']) expect(problems(ok, false)).toEqual([]);
  });
  it('allows the staked one on real estate work', () => {
    expect(problems('s', true)).toEqual([]);
  });
  it('changes to taped, keeping the line and its quantity, and never leaves two', () => {
    expect(withTapedBarrier([{ key: 'k', itemId: 's', qty: 900 }, { key: 'r', itemId: 'r', qty: 5 }], nameOf, 't'))
      .toEqual([{ key: 'k', itemId: 't', qty: 900 }, { key: 'r', itemId: 'r', qty: 5 }]);
    expect(withTapedBarrier([{ key: 'a', itemId: '45' }, { key: 'b', itemId: 'i' }], nameOf, 't')).toEqual([{ key: 'a', itemId: '45' }]);
    expect(withTapedBarrier([{ key: 'a', itemId: 's' }, { key: 'b', itemId: 'i' }], nameOf, 't')).toEqual([{ key: 'a', itemId: 't' }]);
  });
});
