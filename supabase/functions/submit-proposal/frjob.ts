// FieldRoutes job on signing (Nathan 2026-12-11). Pure helper: turns the signed lines into FieldRoutes add-ons.
// Add-ons are FieldRoutes' products; each price item may name its product (price_items.fr_product_id).
// Lines with no product go on "Other Services/Repairs" with the line's name, so nothing is dropped.
// The job discount goes on as one negative "Discount" add-on, so the add-ons add up to the signed total.
// Verified 2026-12-11: subscription/setInitialAddOns takes `addons` = JSON [{productID, amount, quantity, description, taxable}].

export type FrLine = { name: string; qty: number; unit_price: number; line_total: number; fr_product_id: number | null };
export type AddOn = { productID: number; amount: number; quantity: number; description: string; taxable: 0 | 1 };

export const OTHER_PRODUCT_ID = 134;     // "Other Services/Repairs"
export const DISCOUNT_PRODUCT_ID = 70;   // "Discount"

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Add-ons for the signed lines plus a discount line so they total `signedTotal`. */
export function buildAddOns(lines: FrLine[], signedTotal: number): { addons: AddOn[]; listTotal: number; discount: number } {
  const kept = lines.filter(l => Number(l.qty) > 0 && Number(l.line_total) > 0);
  const addons: AddOn[] = kept.map(l => {
    const qty = Number(l.qty), total = Number(l.line_total);
    // FieldRoutes multiplies amount x quantity; use the line's own total when minimums or rounding make qty x price differ.
    const exact = Math.abs(r2(qty * Number(l.unit_price)) - total) < 0.01;
    return {
      productID: l.fr_product_id ?? OTHER_PRODUCT_ID,
      amount: exact ? r2(Number(l.unit_price)) : total,
      quantity: exact ? qty : 1,
      description: (l.fr_product_id ? l.name : `${l.name} (no FieldRoutes product yet)`).slice(0, 120),
      taxable: 0,
    };
  });
  const listTotal = r2(kept.reduce((s, l) => s + Number(l.line_total), 0));
  const discount = r2(listTotal - signedTotal);
  if (discount > 0.009) addons.push({ productID: DISCOUNT_PRODUCT_ID, amount: -discount, quantity: 1, description: 'Discount on signed proposal', taxable: 0 });
  return { addons, listTotal, discount: Math.max(0, discount) };
}
