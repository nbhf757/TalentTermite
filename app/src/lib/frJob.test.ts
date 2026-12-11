import { describe, expect, it } from 'vitest';
import { buildAddOns, DISCOUNT_PRODUCT_ID, OTHER_PRODUCT_ID } from '../../../supabase/functions/submit-proposal/frjob';

describe('FieldRoutes add-ons from signed lines', () => {
  it('maps lines to products and adds the discount', () => {
    const r = buildAddOns([
      { name: 'Floor Joist 2x8x8', qty: 2, unit_price: 225, line_total: 450, fr_product_id: 7 },
      { name: 'Radiant Heat Barrier', qty: 100, unit_price: 1.5, line_total: 150, fr_product_id: null },
    ], 540);
    expect(r.addons[0]).toMatchObject({ productID: 7, amount: 225, quantity: 2 });
    expect(r.addons[1]).toMatchObject({ productID: OTHER_PRODUCT_ID, amount: 1.5, quantity: 100 });
    expect(r.addons[2]).toMatchObject({ productID: DISCOUNT_PRODUCT_ID, amount: -60, quantity: 1 });
    expect(r.addons.reduce((s, a) => s + a.amount * a.quantity, 0)).toBeCloseTo(540, 2);
  });
  it('uses the line total when a minimum price applies', () => {
    const r = buildAddOns([{ name: 'Band Board', qty: 2, unit_price: 225, line_total: 675, fr_product_id: 106 }], 675);
    expect(r.addons).toEqual([{ productID: 106, amount: 675, quantity: 1, description: 'Band Board', taxable: 0 }]);
  });
  it('skips zero lines and adds no discount when there is none', () => {
    expect(buildAddOns([{ name: 'x', qty: 0, unit_price: 5, line_total: 0, fr_product_id: 1 }], 0).addons).toEqual([]);
  });
});
