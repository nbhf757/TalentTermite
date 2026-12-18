// Monday open-proposals email for one sales rep (John Tessier's feedback, Dec 18 2026): every open proposal
// (app, SmarterLaunch, ArcSite) grouped by how long it has been open, newest first in each group.
export type OpenRow = { employee_id: string; rep: string; email: string | null; source: string; customer: string | null;
  address: string | null; phone: string | null; amount: number | string | null; day: string; age_days: number };

export const BUCKETS = [
  { key: '30', label: 'Up to 30 days old', max: 30 },
  { key: '60', label: '31 to 60 days old', max: 60 },
  { key: '90', label: '61 to 90 days old', max: 90 },
  { key: '90+', label: 'Over 90 days old', max: Infinity },
] as const;

export const bucketOf = (age: number) => BUCKETS.find(b => age <= b.max)!.key;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const SRC: Record<string, string> = { app: 'App', smarterlaunch: 'SmarterLaunch', arcsite: 'ArcSite' };
const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: '2-digit', timeZone: 'UTC' });

export function repEmail(rep: string, rows: OpenRow[], note?: string) {
  const first = rep.split(' ')[0];
  const total = rows.reduce((s, r) => s + Number(r.amount ?? 0), 0);
  const groups = BUCKETS.map(b => ({ b, rows: rows.filter(r => bucketOf(r.age_days) === b.key) }));
  const summary = groups.map(g => `${g.b.label.replace(' old', '')}: ${g.rows.length}`).join(' · ');
  const section = (g: (typeof groups)[number]) => {
    const sum = g.rows.reduce((s, r) => s + Number(r.amount ?? 0), 0);
    const body = g.rows.length ? g.rows.map(r => `<tr>
        <td style="padding:6px 8px;border-bottom:1px solid #eee">${esc(r.customer ?? 'Customer')}<div style="color:#6b7280;font-size:12px">${esc(r.address ?? '')}${r.phone ? ` · ${esc(r.phone)}` : ''}</div></td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;white-space:nowrap">${shortDay(r.day)}<div style="color:#6b7280;font-size:12px">${r.age_days} day${r.age_days === 1 ? "" : "s"}</div></td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">${money(Number(r.amount ?? 0))}<div style="color:#6b7280;font-size:12px">${SRC[r.source] ?? esc(r.source)}</div></td>
      </tr>`).join('') : '<tr><td colspan="3" style="padding:6px 8px;color:#6b7280">None.</td></tr>';
    return `<h3 style="margin:20px 0 6px;font-size:15px">${g.b.label}: ${g.rows.length}${g.rows.length ? ` (${money(sum)})` : ''}</h3>
      <table style="border-collapse:collapse;width:100%;font-size:14px">${body}</table>`;
  };
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#111827;max-width:680px">
    ${note ? `<p style="background:#fef3c7;padding:8px 10px;border-radius:6px">${esc(note)}</p>` : ''}
    <p>Good morning ${esc(first)},</p>
    <p>Here are your open proposals: <strong>${rows.length}</strong> worth <strong>${money(total)}</strong>. Start your calls with the oldest ones.</p>
    <p style="color:#6b7280;font-size:13px">${summary}</p>
    ${[...groups].reverse().map(section).join('')}
    <p style="color:#6b7280;font-size:12px;margin-top:24px">From the Talent app (app proposals, SmarterLaunch and ArcSite).<br>Sent by Claude for Nathan</p>
  </div>`;
  return { subject: `Your open proposals: ${rows.length} (${money(total)})`, html };
}
