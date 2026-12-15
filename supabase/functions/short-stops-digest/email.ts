// Email body for the 6 PM short-stop digest. Pure function so it can be unit tested from the app's vitest run.
export type ShortStop = {
  tech: string; crew: string | null; customer: string | null; address: string | null; type_name: string | null;
  time_in: string | null; fr_min: number | string; gps_min: number | string | null;
};

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const time = (t: string | null) => {
  if (!t) return '';
  const m = /T?(\d{2}):(\d{2})/.exec(t.slice(10));
  if (!m) return '';
  const h = Number(m[1]);
  return `${((h + 11) % 12) + 1}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
};

/** GPS read on a short FieldRoutes stop: tells a rushed visit from a late check-in/early check-out. */
export function gpsNote(gps: number | null, limit: number) {
  if (gps == null) return 'no GPS match';
  if (gps >= limit) return `${gps} min (truck was there longer; likely a logging issue)`;
  return `${gps} min (short on GPS too)`;
}

export function digestEmail(day: string, limit: number, stops: ShortStop[]) {
  const date = new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const byTech = new Map<string, ShortStop[]>();
  for (const s of stops) byTech.set(s.tech, [...(byTech.get(s.tech) ?? []), s]);
  const people = [...byTech.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const bothShort = stops.filter(s => s.gps_min != null && Number(s.gps_min) < limit).length;
  const subject = `${stops.length} stop${stops.length === 1 ? '' : 's'} under ${limit} min today (${date})`;
  const td = 'padding:4px 8px;border-bottom:1px solid #eee;font-size:13px;vertical-align:top';
  const sections = people.map(([tech, list]) => `
    <h3 style="margin:16px 0 4px;font-size:15px">${esc(tech)} <span style="color:#666;font-weight:400">· ${esc(list[0].crew ?? '')} · ${list.length} stop${list.length === 1 ? '' : 's'}</span></h3>
    <table style="border-collapse:collapse;width:100%">
      <tr style="text-align:left;color:#666;font-size:12px"><th style="${td}">Time</th><th style="${td}">Customer</th><th style="${td}">Service</th><th style="${td}">FieldRoutes</th><th style="${td}">GPS</th></tr>
      ${list.map(s => `<tr><td style="${td}">${esc(time(s.time_in))}</td><td style="${td}">${esc(s.customer)}<br><span style="color:#666">${esc(s.address)}</span></td><td style="${td}">${esc(s.type_name)}</td><td style="${td}"><strong>${esc(Number(s.fr_min))} min</strong></td><td style="${td}">${esc(gpsNote(s.gps_min == null ? null : Number(s.gps_min), limit))}</td></tr>`).join('')}
    </table>`).join('');
  const html = `<div style="font-family:Arial,sans-serif;color:#222;max-width:760px">
    <p>${stops.length} stop${stops.length === 1 ? ' was' : 's were'} completed in FieldRoutes in under ${limit} minutes on ${esc(date)}${bothShort ? `; ${bothShort} ${bothShort === 1 ? 'was' : 'were'} short on truck GPS too` : ''}.</p>
    <p style="color:#666;font-size:13px">FieldRoutes = check-in to check-out. GPS = how long the truck was parked there, when the truck has a match (no match is normal for stops under ~8 minutes or trucks without GPS). A long GPS time on a short FieldRoutes stop usually means a late check-in or early check-out, not a rushed visit.</p>
    ${sections}
    <p style="color:#666;font-size:12px;margin-top:20px">Automatic daily list from the Talent app, weekdays at 6 PM.<br>Sent by Claude for Nathan</p>
  </div>`;
  return { subject, html };
}
