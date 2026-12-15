// The office email for a pest tech lead. Kept apart from index.ts so it can be tested.
// Labels must match app/src/lib/pest.ts FINDINGS.
export const FINDING_LABELS: Record<string, string> = {
  standing_water: 'Standing water', wet_soil: 'Wet or muddy soil', barrier_torn: 'Vapor barrier torn, missing or wet',
  mold: 'Mold or fungus on wood', wood_rot: 'Rotted, sagging or damaged wood', insulation_down: 'Insulation falling down or wet',
  dehu_off: 'Dehumidifier off or not draining', musty: 'Musty smell / high humidity', termites: 'Termite signs (tubes, damage)',
  attic_insulation: 'Attic insulation thin or matted', attic_moisture: 'Attic moisture, mold or roof leak stains',
  attic_pests: 'Rodent or wildlife signs in attic', yard_water: 'Water pooling at the foundation', gutters: 'Gutters or downspouts dumping at the house',
  wood_outside: 'Rotted trim, siding or deck', other: 'Other',
};
const SPOTS: Record<string, string> = { crawl: 'Crawl space door', attic: 'Attic hatch', outside: 'Outside' };
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

type Lead = { tech_name: string | null; customer_name: string | null; address: string | null; fr_customer_id: string | null;
  spots: string[]; findings: string[]; note: string | null; photos: string[] };

export function leadEmail(l: Lead, appUrl: string, labels = FINDING_LABELS) {
  const who = l.customer_name || l.address || 'a customer';
  const items = l.findings.map(f => labels[f] ?? f);
  return {
    subject: `Tech lead: ${who} - ${items.slice(0, 2).join(', ')}${items.length > 2 ? '…' : ''} (${l.tech_name ?? 'pest tech'})`,
    html:
      `<p><strong>${esc(l.tech_name ?? 'A pest tech')}</strong> saw something at <strong>${esc(who)}</strong>` +
      (l.address ? ` (${esc(l.address)})` : '') + `.</p>` +
      (l.spots.length ? `<p>Looked at: ${esc(l.spots.map(s => SPOTS[s] ?? s).join(', '))}</p>` : '') +
      `<ul>${items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` +
      (l.note ? `<p>Note: ${esc(l.note)}</p>` : '') +
      (l.fr_customer_id ? `<p>FieldRoutes customer #${esc(l.fr_customer_id)}</p>` : '') +
      `<p>Please call to book an inspection. ${l.photos.length ? `${l.photos.length} photo${l.photos.length > 1 ? 's' : ''} attached. ` : ''}` +
      `Mark it booked, sold or no sale in the app under Sales &gt; Tech leads: <a href="${esc(appUrl)}">${esc(appUrl)}</a></p>`,
  };
}
