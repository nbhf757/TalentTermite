import { describe, expect, it } from 'vitest';
import { defaultQty, discountLabel, discountStatus, downPayment, lineTotal, MILITARY_PCT, quote, recurringAfter, recurringSummary, withOverride, type PriceItem } from './pricing';

const item = (p: Partial<PriceItem>): PriceItem => ({
  id: 'x', section: 'moisture', name: 'x', unit: 'sf', qty_source: 'manual',
  waste_factor: 1, unit_price: 1, min_price: null, initial_price: null, ...p,
});

const totals = { perimeterLf: 164, interiorSf: 1320, atticSf: 1405, exteriorLf: 188 };

describe('pricing', () => {
  it('quantities come from the drawing', () => {
    expect(defaultQty(item({ qty_source: 'interior_sf', waste_factor: 1.1 }), totals)).toBe(1452);
    expect(defaultQty(item({ qty_source: 'perimeter_lf' }), totals)).toBe(164);
    expect(defaultQty(item({ qty_source: 'exterior_lf' }), totals)).toBe(188);
    expect(defaultQty(item({ qty_source: 'attic_sf' }), totals)).toBe(1405);
    expect(defaultQty(item({ qty_source: 'manual' }), totals)).toBe(1);
  });

  it('minimums apply (Termidor $8.65/lf, min $425)', () => {
    const termidor = item({ section: 'pest', unit: 'lf', unit_price: 8.65, min_price: 425 });
    expect(lineTotal({ item: termidor, qty: 40 })).toBe(425);
    expect(lineTotal({ item: termidor, qty: 164 })).toBe(1418.6);
  });

  it('recurring services charge the initial on the proposal', () => {
    const plus = item({ section: 'recurring', unit: 'each', unit_price: 69, initial_price: 250 });
    expect(lineTotal({ item: plus, qty: 1 })).toBe(250);
  });

  it('discount rules: 5% rep, >5% manager flag, 10% and up approval', () => {
    expect(discountStatus(0)).toBe('none');
    expect(discountStatus(5)).toBe('ok');
    expect(discountStatus(7.5)).toBe('manager_flag');
    expect(discountStatus(10)).toBe('needs_approval');
    expect(discountStatus(12)).toBe('needs_approval');
  });

  it('military is an automatic 10% off, no approval, initial and recurring', () => {
    const l = [{ item: item({ unit_price: 10 }), qty: 100 }];
    expect(quote(l, 8).discountStatus).toBe('manager_flag');
    expect(quote(l, 8, { military: true }).discountStatus).toBe('ok');
    const q = quote(l, MILITARY_PCT, { military: true });
    expect(q.discountStatus).toBe('ok');
    expect(q.total).toBe(900);
    // An incentive on top of military goes over 10% and needs an approver (Nathan 2026-12-23).
    const stacked = quote(l, 15, { military: true });
    expect(stacked.discountStatus).toBe('needs_approval');
    expect(stacked.total).toBe(850);
    expect(discountLabel(10, true)).toBe('Military discount (10%)');
    expect(discountLabel(15, true)).toBe('Military and special discount (15%)');
    expect(discountLabel(15, false)).toBe('Discount (15%)');
    const r = { ...item({ section: 'recurring' }), recurring_price: 55, recurring_interval: 'quarterly' };
    expect(recurringAfter(55, MILITARY_PCT)).toBe(49.5);
    expect(Object.values(recurringSummary([r], MILITARY_PCT))).toEqual([49.5]);
    expect(Object.values(recurringSummary([r]))).toEqual([55]);
  });

  it('jobs over $4,000 require 25% down', () => {
    const vb = item({ unit_price: 3.8 });
    const q = quote([{ item: vb, qty: 1452 }], 0);
    expect(q.total).toBe(5517.6);
    expect(q.requiredDownPct).toBe(25);
    expect(q.requiredDown).toBe(1379.4);
    expect(quote([{ item: vb, qty: 100 }], 0).requiredDownPct).toBe(0);
  });

  it('down payment: dollars or percent, and checks the minimum', () => {
    expect(downPayment(8000, { pct: 25 })).toEqual({ amount: 2000, pct: 25, balance: 6000, belowRequired: false });
    expect(downPayment(8000, { amount: 1000 }, 2000)).toEqual({ amount: 1000, pct: 12.5, balance: 7000, belowRequired: true });
  });
});

describe('recurringSummary', () => {
  it('groups ongoing charges by interval', () => {
    expect(recurringSummary([
      { recurring_price: 99, recurring_interval: 'month' },
      { recurring_price: 30, recurring_interval: 'month' },
      { recurring_price: 175, recurring_interval: 'year' },
      { recurring_price: null, recurring_interval: null },
    ])).toEqual({ month: 129, year: 175 });
  });
});

describe('packagePriceText', () => {
  it('shows start-up and ongoing amounts separately', async () => {
    const { packagePriceText } = await import('./proposalDoc');
    expect(packagePriceText({ price: 979, recurring: { month: 99 } })).toBe('$979.00 to start + $99.00 per month');
    expect(packagePriceText({ price: 0, recurring: { month: 99 } })).toBe('$99.00 per month');
    expect(packagePriceText({ price: 1200, recurring: {} })).toBe('$1,200.00');
  });
});

describe('ongoing service price override', () => {
  const svc = { ...item({ section: 'recurring', initial_price: 199 }), recurring_price: 55, recurring_interval: 'month' };
  it('rep can set any initial and recurring price on ongoing services', () => {
    const o = withOverride(svc, { initialPrice: 0, recurringPrice: 39.999 });
    expect(o.initial_price).toBe(0);
    expect(o.recurring_price).toBe(40);
    expect(lineTotal({ item: o, qty: 1 })).toBe(0);
    expect(withOverride(svc, { initialPrice: null }).initial_price).toBe(199);
    expect(withOverride(svc, { recurringPrice: -5 }).recurring_price).toBe(55);
  });
  it('never changes other sections', () => {
    const job = item({ section: 'moisture', initial_price: 10 });
    expect(withOverride(job, { initialPrice: 0 })).toBe(job);
  });
});

describe('custom item (Nathan 2026-12-22)', () => {
  it('is priced from the rep-typed price, $0 until typed', () => {
    const c = item({ section: 'pest', name: 'Custom item', unit: 'lump', unit_price: 0 });
    expect(withOverride(c, { customPrice: 1250.555 }).unit_price).toBe(1250.56);
    expect(withOverride(c, {}).unit_price).toBe(0);
    expect(lineTotal({ item: withOverride(c, { customPrice: 900 }), qty: 1 })).toBe(900);
  });
});

describe('Talent Plus billed quarterly (Nathan 2026-12-29)', () => {
  const plus = { section: 'recurring', name: 'Talent Plus', initial_price: 200, recurring_price: 59, recurring_interval: 'month' as string | null };
  it('keeps the start price and bills 3 months each quarter', () => {
    expect(withOverride(plus, { billing: 'quarter' })).toMatchObject({ initial_price: 200, recurring_price: 177, recurring_interval: 'quarter' });
    expect(withOverride(plus, { billing: 'quarter', recurringPrice: 55 })).toMatchObject({ recurring_price: 165, recurring_interval: 'quarter' });
    expect(withOverride(plus, {})).toMatchObject({ recurring_price: 59, recurring_interval: 'month' });
  });
  it('only for the approved plans', () => {
    expect(withOverride({ ...plus, name: 'Talent Premium' }, { billing: 'quarter' })).toMatchObject({ recurring_interval: 'month', recurring_price: 59 });
  });
});

describe('rep-priced items (Nathan 2026-12-29)', () => {
  const spot = { section: 'pest', name: 'Interior Termite Spot Treatment', initial_price: null, unit: 'lump', unit_price: 275 };
  it('lets the rep change the price on interior spot and wall foam only', () => {
    expect(withOverride(spot, { customPrice: 350 }).unit_price).toBe(350);
    expect(withOverride(spot, {}).unit_price).toBe(275);
    expect(withOverride({ ...spot, name: 'DSV Fog (under 1,500 sq ft)' }, { customPrice: 1 }).unit_price).toBe(275);
  });
});
