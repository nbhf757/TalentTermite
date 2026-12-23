// Emails to Talent staff about a proposal (Nathan 2026-12-04): the customer opened it (rep only, email only, never text),
// and it was signed (Lindsey, John and the rep). Plain builders so they can be tested.
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

type Cust = { first_name: string | null; last_name: string | null; phone?: string | null; address?: string | null };

export function viewEmail(number: number, c: Cust, total: number, count: number) {
  const name = `${c.first_name ?? ''} ${c.last_name ?? ''}`.trim() || 'Your customer';
  const again = count > 1;
  return {
    subject: `${name} ${again ? 'opened their proposal again' : 'opened their proposal'} (#${number})`,
    html: `<p>${esc(name)} ${again ? `opened proposal #${number} again (${count} times so far)` : `just opened proposal #${number}`}. Total ${esc(money(total))}.</p>` +
      (c.address ? `<p>${esc(c.address)}</p>` : '') +
      `<p>Good time to follow up${c.phone ? `: ${esc(c.phone)}` : ''}.</p>`,
  };
}

export function signedEmail(a: { number: number; customer: string; rep: string; online: boolean; payment: string; total: number; down: number; outNames: string[];
  outside?: { by: string }; attached?: boolean }) {
  const how = a.outside ? ' outside the app (on paper or in another signing tool)' : a.online ? ' online' : ` in person with ${esc(a.rep)}`;
  return {
    subject: `SIGNED${a.online ? ' online' : ''} - proposal #${a.number} (${a.customer})`,
    html: `<p>${esc(a.customer)} signed proposal #${a.number}${how}. Sold by ${esc(a.rep)}.${a.outside ? ` Recorded by ${esc(a.outside.by)}.` : ''}</p>` +
      `<p>Total ${esc(money(a.total))}${a.down > 0 ? `, ${esc(money(a.down))} down` : ''}. Payment: ${esc(a.payment)}.</p>` +
      (a.outNames.length ? `<p><strong>Left out for now:</strong> ${esc(a.outNames.join(', '))}. Worth a follow-up later.</p>` : '') +
      `<p>The signed PDF ${a.attached === false ? 'is too big to attach. It is in FieldRoutes.' : 'is attached and is in FieldRoutes.'}</p>`,
  };
}
