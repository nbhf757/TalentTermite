// Customer leaves whole packages out when signing from the email link (Nathan 2026-12-03). Never single lines.
// Same math and wording as app/src/lib/proposalDoc.ts (choiceTotals, totalBlocks, chosenBlocks); keep them in step.
export type Block = { kind: 'h' | 'sub' | 'p' | 'small' | 'li' | 'row' | 'qr' | 'plan' | 'photo' | 'seen'; text: string; right?: string; bold?: boolean; png?: string; pkg?: string; tag?: 'total' | 'declined' | 'schedule'; map?: unknown; photos?: unknown };
export type Choice = { packages: { key: string; name: string; price: number; recurring: Record<string, number> }[]; discountPct: number; downPct: number; military: boolean;
  /** No 25% minimum (financed or paid at closing) and "Due at closing" (Nathan 2026-12-15). */
  noDown?: boolean; closing?: boolean };

const r2 = (n: number) => Math.round(n * 100) / 100;
const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const INTERVAL: Record<string, string> = { month: 'per month', quarter: 'per quarter', year: 'per year', service: 'per service' };
const DEPOSIT_THRESHOLD = 4000, DEPOSIT_PCT = 25;

export function choiceTotals(c: Choice, declined: string[]) {
  const kept = c.packages.filter(p => !declined.includes(p.key));
  const subtotal = r2(kept.reduce((s, p) => s + Number(p.price || 0), 0));
  const discountAmount = r2(subtotal * c.discountPct / 100);
  const total = r2(subtotal - discountAmount);
  const pct = total > DEPOSIT_THRESHOLD && !c.noDown ? Math.max(c.downPct, DEPOSIT_PCT) : c.downPct;
  const amount = r2(Math.min(Math.max(total * pct / 100, 0), total));
  const down = { amount, pct: total > 0 ? r2(amount / total * 100) : 0, balance: r2(total - amount) };
  const ongoing: Record<string, number> = {};
  for (const p of kept) for (const [k, v] of Object.entries(p.recurring ?? {})) ongoing[k] = r2((ongoing[k] ?? 0) + v);
  return { subtotal, discountPct: c.discountPct, discountAmount, total, down, ongoing, kept, closing: !!c.closing };
}

/** Same wording as discountLabel in app/src/lib/pricing.ts: over 10% with military, an incentive is stacked on top. */
const discountLabel = (pct: number, military: boolean) =>
  `${military ? (pct > 10 ? 'Military and special discount' : 'Military discount') : 'Discount'} (${pct}%)`;

function totalBlocks(t: ReturnType<typeof choiceTotals>, military: boolean): Block[] {
  const b: Block[] = [];
  if (t.discountAmount > 0) {
    b.push({ kind: 'row', text: 'Plan value', right: money(t.subtotal) });
    b.push({ kind: 'row', text: discountLabel(t.discountPct, military), right: `-${money(t.discountAmount)}` });
  }
  b.push({ kind: 'row', text: Object.keys(t.ongoing).length ? 'Total Investment (one-time and start-up)' : 'Total Investment', right: money(t.total), bold: true });
  for (const [k, amt] of Object.entries(t.ongoing)) b.push({ kind: 'row', text: 'Plus ongoing service', right: `${money(amt)} ${INTERVAL[k]}` });
  if (t.total > 0) {
    b.push({ kind: 'row', text: t.down.amount > 0 ? `Down payment (${t.down.pct}%)` : 'Down payment', right: money(t.down.amount) });
    b.push({ kind: 'row', text: t.closing ? 'Due at closing' : 'Balance at completion', right: money(t.down.balance) });
  }
  return b.map(x => ({ ...x, tag: 'total' as const }));
}

/** The customer picked financing for the whole job online, so no down payment is due (Nathan 2026-12-15): the down payment row
 *  says $0.00 and the balance is the whole total. Jobs paid at closing already have no down payment. */
export function financedBlocks(blocks: Block[]): Block[] {
  const total = blocks.find(b => b.tag === 'total' && b.bold)?.right;
  if (!total) return blocks;
  return blocks.map(b => b.tag !== 'total' ? b
    : b.text.startsWith('Down payment') ? { ...b, text: 'Down payment', right: money(0) }
    : b.text === 'Balance at completion' ? { ...b, right: total } : b);
}

/** Blocks for what the customer kept: left-out packages are dropped and named in one note under the total. */
export function chosenBlocks(blocks: Block[], c: Choice, declined: string[]): Block[] {
  const t = choiceTotals(c, declined);
  const names = c.packages.filter(p => declined.includes(p.key)).map(p => p.name);
  const out: Block[] = [];
  let placed = false;
  for (const b of blocks) {
    if (b.tag === 'declined') continue;
    if (b.tag === 'total') {
      if (!placed) { out.push(...totalBlocks(t, c.military), { kind: 'small', text: `Not included at this time (customer's choice): ${names.join(', ')}.`, tag: 'declined' }); placed = true; }
      continue;
    }
    if (b.pkg && declined.includes(b.pkg)) continue;
    out.push(b);
  }
  return out;
}
