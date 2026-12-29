// Email to John when a proposal is saved at 10% off or more (Nathan 2026-12-23), military included. Plain builder, so it can be tested.
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

export type DiscountInfo = { number: number; signed: boolean; pct: number; amount: number; subtotal: number; total: number;
  military: boolean; approver: string | null; rep: string; customer: string; address: string };

export function discountEmail(d: DiscountInfo) {
  // Same rule as quote() in app/src/lib/pricing.ts: military 10% alone needs no approver.
  const approval = d.approver ? `Approved by: ${d.approver} (picked by the rep)`
    : d.military && d.pct <= 10 ? 'Military discount, no approval needed' : 'No approver on file';
  const rows: [string, string][] = [
    ['Rep', d.rep], ['Customer', [d.customer, d.address].filter(Boolean).join(', ')],
    ['Before discount', money(d.subtotal)], ['Discount', `${d.pct}% (${money(d.amount)})${d.military ? ', includes military' : ''}`],
    ['Total', money(d.total)], ['Approval', approval.replace(/^Approved by: /, '')], ['Status', d.signed ? 'Signed' : 'Not signed yet'],
  ];
  return {
    subject: `${d.pct}% discount on proposal #${d.number} (${d.rep})`,
    html: `<p>${esc(d.rep)} saved proposal #${d.number} with ${d.pct}% off.</p><table>` +
      rows.map(([k, v]) => `<tr><td style="padding:2px 14px 2px 0;color:#666">${esc(k)}</td><td><b>${esc(v)}</b></td></tr>`).join('') +
      '</table><p>Sent by the Talent app.</p>',
  };
}
