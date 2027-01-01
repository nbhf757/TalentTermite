// What the server checks before it saves a proposal, so the rules hold even if the screen is out of date or skipped
// (app checkup, Nathan 2026-12-31). Plain checks with no server calls, so they can be tested. Same rules as
// app/src/lib/pricing.ts (quote, zeroQtyProblems); a test keeps the approver lists the same.

/** Who can approve a discount (Nathan 2026-11-23, 2026-12-23). Same list as APPROVERS in app/src/lib/pricing.ts. */
export const APPROVERS = ['John Tessier', 'Ian Shiner', 'Nathan Bullock'];
const REP_MAX = 5, NEEDS_APPROVAL = 10, MILITARY = 10;

export type CheckInput = {
  quote: { subtotal: number; discount_pct: number; discount_amount: number; total: number; approver: string | null };
  lines: Record<string, unknown>[];
  /** The rep ticked Military discount. */
  military: boolean;
  doc?: { blocks?: { tag?: string; bold?: boolean; right?: string }[]; choice?: { discountPct?: number } | null } | null;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const near = (a: number, b: number) => Math.abs(a - b) < 0.015;
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const OUT_OF_STEP = 'The prices on this proposal do not add up. Refresh the app, open the proposal again and check the total.';

/** The approval to save: worked out here, never taken from the device. */
export function approvalFor(pct: number, military: boolean): 'none' | 'manager_flag' | 'approved' {
  if (pct <= REP_MAX || (military && pct <= MILITARY)) return 'none';
  return pct < NEEDS_APPROVAL ? 'manager_flag' : 'approved';
}

/** What is wrong with it, in words the rep can act on, or null when it can be saved. */
export function checkProposal({ quote: q, lines, military, doc }: CheckInput): string | null {
  if (!lines?.length) return 'The proposal has no work on it.';
  for (const l of lines) {
    const name = String(l.name ?? 'An item');
    if (!isNum(l.qty) || !isNum(l.unit_price) || !isNum(l.line_total) || l.unit_price < 0 || l.line_total < 0) return `Check the quantity and price of ${name}.`;
    if (l.section === 'recurring') continue; // ongoing services have a start price, not a quantity
    if (!(l.qty > 0)) return `${name} has a quantity of 0. Type the quantity or remove it.`;
    if (l.line_total < r2(l.qty * l.unit_price) - 0.015) return OUT_OF_STEP; // above it is fine: some items have a minimum price
  }
  if (!isNum(q?.discount_pct) || q.discount_pct < 0 || q.discount_pct > 100) return 'Check the discount percent.';
  if (approvalFor(q.discount_pct, military) === 'approved' && !APPROVERS.includes(q.approver ?? ''))
    return `Choose who approved the ${q.discount_pct}% discount.`;
  // The discount that was checked has to be the one in the price.
  const subtotal = r2(lines.reduce((s, l) => s + Number(l.line_total), 0)), off = r2(subtotal * q.discount_pct / 100);
  if (![q.subtotal, q.discount_amount, q.total].every(isNum) || !near(q.subtotal, subtotal) || !near(q.discount_amount, off) || !near(q.total, subtotal - off)) return OUT_OF_STEP;
  // And the one the customer reads and signs.
  const shown = doc?.blocks?.find(b => b.tag === 'total' && b.bold)?.right;
  if (shown && !near(Number(shown.replace(/[^0-9.]/g, '')), q.total)) return OUT_OF_STEP;
  if (doc?.choice && Number(doc.choice.discountPct) !== q.discount_pct) return OUT_OF_STEP;
  return null;
}
