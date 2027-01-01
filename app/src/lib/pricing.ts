// Pricing rules for a proposal. Pure functions so they run the same offline and on the server.
import type { Totals } from './footprint';

export type PriceItem = {
  id: string;
  section: 'foundation' | 'moisture' | 'pest' | 'attic' | 'recurring';
  name: string;
  unit: 'each' | 'lf' | 'sf' | 'hour' | 'lump';
  qty_source: 'perimeter_lf' | 'exterior_lf' | 'interior_sf' | 'attic_sf' | 'manual' | null;
  waste_factor: number;
  unit_price: number;
  min_price: number | null;
  initial_price: number | null;
};

export type Line = { item: PriceItem; qty: number };

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Default quantity for an item, taken from the drawing totals. Manual items start at 1, or the count marked on the drawing. */
export function defaultQty(item: PriceItem, t: Totals): number {
  const wf = item.waste_factor || 1;
  switch (item.qty_source) {
    case 'perimeter_lf': return r2(t.perimeterLf * wf);
    case 'exterior_lf': return r2(t.exteriorLf * wf);
    case 'interior_sf': return r2(t.interiorSf * wf);
    case 'attic_sf': return r2(t.atticSf * wf);
    // Woodwork follows the drawing's marks: 2 joist marks of 2x8x8 = qty 2 (Nathan 2026-12-15).
    default: return t.counts?.[item.name] ?? 1;
  }
}

/** Line total: qty x unit price, never below the item's minimum. Recurring items charge the initial here. */
export function lineTotal(l: Line): number {
  if (l.item.section === 'recurring') return r2(l.item.initial_price ?? 0);
  const raw = l.qty * l.item.unit_price;
  return r2(l.item.min_price != null ? Math.max(raw, l.item.min_price) : raw);
}

export type DiscountStatus = 'none' | 'ok' | 'manager_flag' | 'needs_approval';

export const DISCOUNT_REP_MAX = 5;      // up to 5%: rep decides
export const DISCOUNT_APPROVAL_PCT = 10; // 10% and up needs John, Ian or Nathan

/**
 * Discount rules (Nathan, 2026-11-23): up to 5% the rep decides; over 5% flags the manager;
 * 10% and up needs John, Ian or Nathan to approve. Over 10% used to be blocked; since 2026-12-23 it needs the
 * approval too, so an incentive can go on top of a military discount (Nathan).
 */
export function discountStatus(pct: number): DiscountStatus {
  if (pct <= 0) return 'none';
  if (pct <= DISCOUNT_REP_MAX) return 'ok';
  if (pct < DISCOUNT_APPROVAL_PCT) return 'manager_flag';
  return 'needs_approval';
}

/** Who can approve a discount. The server checks the same list (submit-proposal/checks.ts). */
export const APPROVERS = ['John Tessier', 'Ian Shiner', 'Nathan Bullock'];

/** One message per item with nothing to do: 0 sq ft because there is no drawing, for example (app checkup, Nathan 2026-12-31).
 *  Ongoing services have a start price, not a quantity. */
export const zeroQtyProblems = (lines: { item: Pick<PriceItem, 'name' | 'section'>; qty: number }[]) =>
  lines.filter(l => l.item.section !== 'recurring' && !(l.qty > 0)).map(l => `${l.item.name} has a quantity of 0. Type the quantity on the Work step, or remove it.`);

export const DEPOSIT_THRESHOLD = 4000;
export const DEPOSIT_PCT = 25;

export type Quote = {
  subtotal: number;
  discountPct: number;
  discountAmount: number;
  total: number;
  discountStatus: DiscountStatus;
  requiredDownPct: number;   // 25% on jobs over $4,000, else 0 (0 when financed or paid at closing)
  requiredDown: number;
};

/** Military discount (Nathan 2026-12-04): checking Military sets 10% off the job AND 10% off recurring charges,
 *  with no manager flag or approver needed. */
export const MILITARY_PCT = 10;

/** What the customer sees next to the discount. Over 10% with military ticked, an incentive is stacked on top.
 *  Keep in step with discountLabel in submit-proposal/choice.ts. */
export const discountLabel = (pct: number, military: boolean) =>
  `${military ? (pct > MILITARY_PCT ? 'Military and special discount' : 'Military discount') : 'Discount'} (${pct}%)`;

/** military: a military discount up to 10% doesn't flag the manager or need approval (Nathan 2026-11-23, 2026-12-04). */
export function quote(lines: Line[], discountPct: number, opts: { military?: boolean; noDown?: boolean } = {}): Quote {
  const subtotal = r2(lines.reduce((s, l) => s + lineTotal(l), 0));
  const pct = Math.max(0, discountPct);
  const discountAmount = r2(subtotal * pct / 100);
  const total = r2(subtotal - discountAmount);
  // No down payment is required when the whole job is financed or it is paid at closing (Nathan 2026-12-15).
  const requiredDownPct = total > DEPOSIT_THRESHOLD && !opts.noDown ? DEPOSIT_PCT : 0;
  return {
    subtotal, discountPct: pct, discountAmount, total,
    discountStatus: opts.military && pct > 0 && pct <= MILITARY_PCT ? 'ok' : discountStatus(pct),
    requiredDownPct,
    requiredDown: r2(total * requiredDownPct / 100),
  };
}

/** Down payment entered as dollars or percent; the other is filled in. Never below the required amount. */
export function downPayment(total: number, input: { amount?: number; pct?: number }, requiredDown = 0) {
  let amount = input.amount ?? (input.pct != null ? total * input.pct / 100 : 0);
  amount = r2(Math.min(Math.max(amount, 0), total));
  const pct = total > 0 ? r2(amount / total * 100) : 0;
  return { amount, pct, balance: r2(total - amount), belowRequired: amount < requiredDown };
}

/** Ongoing charges after the job, grouped by billing interval, e.g. { month: 99, year: 175 }. */
export function recurringSummary(items: { recurring_price: number | null; recurring_interval: string | null }[], offPct = 0) {
  const out: Record<string, number> = {};
  for (const i of items) {
    if (i.recurring_price == null || !i.recurring_interval) continue;
    out[i.recurring_interval] = r2((out[i.recurring_interval] ?? 0) + recurringAfter(i.recurring_price, offPct));
  }
  return out;
}

/** A recurring charge after a percent off (military), to the cent. */
export const recurringAfter = (price: number, offPct = 0) => r2(price * (1 - offPct / 100));

/** Ongoing services only (Nathan 2026-12-04): the rep may set any initial and recurring price, no limits, e.g. to throw
 *  service in on a larger job. Blank (null/undefined) keeps the price book. Other sections are never changed here. */
export type PriceOverride = { initialPrice?: number | null; recurringPrice?: number | null; hourlyRate?: number | null; customPrice?: number | null;
  /** Bill a monthly plan once a quarter (Nathan 2026-12-29, Ricky's ask): same start price, then 3 months' price each quarter. */
  billing?: 'quarter' };
/** Monthly plans that may be billed quarterly (Nathan approved Talent Plus 2026-12-29). */
export const QUARTERLY_PLANS = ['Talent Plus'];
export const canBillQuarterly = (i: { name?: string; recurring_interval?: string | null }) => i.recurring_interval === 'month' && QUARTERLY_PLANS.includes(i.name ?? '');
/** Custom item (Ricky's feedback, Nathan 2026-12-22 "Yes, rep types the price"): the rep writes the work and types the
 *  whole price. Each one emails Nathan and John when the proposal is saved. */
export const CUSTOM_ITEM = 'Custom item';
export const isCustomItem = (i: { name?: string } | null | undefined) => i?.name === CUSTOM_ITEM;
/** Book items whose price the rep may change (Nathan 2026-12-29: $275 each, "allow reps to modify pricing for just those two"). */
export const REP_PRICED = ['Interior Termite Spot Treatment', 'Termite Wall Foam Treatment'];
export const isRepPriced = (i: { name?: string } | null | undefined) => REP_PRICED.includes(i?.name ?? '');
/** Rep's prices: any initial/recurring price on ongoing services, and the rate on hourly work (Nathan 2026-12-04). */
export function withOverride<T extends { section: string; initial_price: number | null; recurring_price?: number | null; recurring_interval?: string | null; unit?: string; unit_price?: number; name?: string }>(item: T, o: PriceOverride): T {
  const ok = (n: number | null | undefined): n is number => n != null && Number.isFinite(n) && n >= 0;
  if (isCustomItem(item)) return { ...item, unit_price: ok(o.customPrice) ? r2(o.customPrice) : 0 };
  if (isRepPriced(item)) return ok(o.customPrice) ? { ...item, unit_price: r2(o.customPrice) } : item;
  if (item.unit === 'hour' && item.section !== 'recurring') return ok(o.hourlyRate) ? { ...item, unit_price: r2(o.hourlyRate) } : item;
  if (item.section !== 'recurring') return item;
  const monthly = ok(o.recurringPrice) ? r2(o.recurringPrice) : item.recurring_price;
  const quarterly = o.billing === 'quarter' && canBillQuarterly(item) && monthly != null;
  return {
    ...item,
    ...(ok(o.initialPrice) ? { initial_price: r2(o.initialPrice) } : {}),
    ...(ok(o.recurringPrice) ? { recurring_price: r2(o.recurringPrice) } : {}),
    ...(quarterly ? { recurring_price: r2(monthly! * 3), recurring_interval: 'quarter' } : {}),
  };
}
