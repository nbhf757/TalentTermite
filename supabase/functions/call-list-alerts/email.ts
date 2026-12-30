// John's morning email (John Tessier, via Nathan 2026-12-29): customers one day past the limit with no Podium call, and follow-up dates
// nobody called on. One email, grouped by rep. Plain builder, so it can be tested.
export type AlertRow = { key: string; kind: 'no_call' | 'date'; deadline: string; rep: string; customer: string | null; city: string | null; amount: number | string | null;
  phone: string | null; follow_up: string | null; last_call: string | null; sent: string };
export type Alerts = { today: string; too_old_days: number; rows: AlertRow[]; waiting: Record<string, number>; backlog: Record<string, number> };

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const ago = (d: string, today: string) => Math.round((Date.parse(today) - Date.parse(d)) / 864e5);
const total = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0);
const td = 'style="padding:7px 10px 7px 0;border-bottom:1px solid #e5e7eb;vertical-align:top"';

export function alertEmail(a: Alerts) {
  const n = a.rows.length, reps = [...new Set(a.rows.map(r => r.rep))].sort();
  const why = (r: AlertRow) => r.kind === 'date' ? `Follow-up was due ${day(r.follow_up!)}. No Podium call since.`
    : r.last_call && r.last_call > r.sent ? `Last call ${day(r.last_call)}, ${ago(r.last_call, a.today)} days ago.` : `Sent ${day(r.sent)}, ${ago(r.sent, a.today)} days ago. No Podium call yet.`;
  const section = (rep: string) => {
    const rows = a.rows.filter(r => r.rep === rep).sort((x, y) => x.kind.localeCompare(y.kind) || Number(y.amount ?? 0) - Number(x.amount ?? 0));
    return `<h3 style="margin:22px 0 4px;font-size:16px">${esc(rep)}: ${rows.length}</h3><table style="border-collapse:collapse;width:100%;font-size:14px">` +
      rows.map(r => `<tr><td ${td}><b>${esc(r.customer || 'No name')}</b>${r.city ? `, ${esc(r.city)}` : ''}<br>${esc(why(r))}</td><td ${td} align="right">${r.amount == null ? '' : money(Number(r.amount))}</td></tr>`).join('') + '</table>';
  };
  const list = (m: Record<string, number>) => Object.entries(m).sort((x, y) => y[1] - x[1]).map(([r, c]) => `${esc(r)} ${c}`).join(', ');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#111827;max-width:640px"><p>Good morning John,</p>` +
    `<p>${n} ${n === 1 ? 'customer needs' : 'customers need'} a call. Each one either went more than ${a.too_old_days} days without a Podium call or had a follow-up date that passed without one.</p>` +
    reps.map(section).join('') +
    (total(a.waiting) ? `<p style="margin-top:22px"><b>Still not called from earlier emails:</b> ${list(a.waiting)}</p>` : '') +
    (total(a.backlog) ? `<p><b>Already late before these emails started:</b> ${list(a.backlog)}</p>` : '') +
    '<p>The Calls tab in the Talent app shows all of them.</p><p style="color:#6b7280;font-size:12px">Sent by Claude for Nathan</p></div>';
  return { subject: `${n} ${n === 1 ? 'customer' : 'customers'} not followed up on (${reps.map(r => `${r.split(' ')[0]} ${a.rows.filter(x => x.rep === r).length}`).join(', ')})`, html };
}
export const notReadEmail = (n: number) => ({ subject: 'Follow-up alerts are delayed: Podium could not be read',
  html: `<p>Good morning John,</p><p>The app could not read this morning's Podium calls, so it is holding ${n} possible ${n === 1 ? 'alert' : 'alerts'} rather than blame a rep for a call it cannot see. They will come on the next workday.</p><p style="color:#6b7280;font-size:12px">Sent by Claude for Nathan</p>` });
