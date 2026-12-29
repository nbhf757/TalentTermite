// Address matching + photo helpers for cc-property-photos. Same rule as submit-wdi and crew-photos: the CompanyCam job
// has the same house number and street name; a matching city breaks ties.
export type Project = { id: string | number; name?: string | null; project_url?: string; address?: { street_address_1?: string; city?: string } };
export type Photo = {
  id: string | number; captured_at: number | string; internal?: boolean; creator_name?: string; // captured_at: v2 = unix seconds
  description?: unknown; uris?: { type: string; uri?: string; url?: string }[];
};

const words = (s: string) => s.toLowerCase().replace(/[^\w\s]/g, ' ').split(/\s+/).filter(Boolean);

export async function findProject(search: (q: string) => Promise<Project[]>, street: string, city: string | null): Promise<Project | null> {
  const w = words(street.split(',')[0] ?? '');
  const name = w.slice(1).find(x => x.length >= 3);
  if (!name || !/^\d+[a-z]?$/.test(w[0] ?? '')) return null;
  const hits = (await search(`${w[0]} ${name}`)).filter(p => {
    const pw = words(p.address?.street_address_1 || p.name || '');
    return pw[0] === w[0] && pw.includes(name);
  });
  const c = (city ?? street.split(',')[1] ?? '').trim().toLowerCase();
  return hits.find(p => c && (p.address?.city ?? '').trim().toLowerCase() === c) ?? hits[0] ?? null;
}

/** The person's own note on the photo (never CompanyCam's AI summary), plain text, max 200 characters. */
export function photoNote(p: Photo): string {
  const d = p.description;
  const t = typeof d === 'string' ? d : d && typeof d === 'object' && typeof (d as { text?: unknown }).text === 'string' ? (d as { text: string }).text : '';
  return t.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}

export function pickUri(p: Photo, order: string[]): string | null {
  for (const t of order) {
    const u = p.uris?.find(x => x.type === t);
    const v = u?.uri ?? u?.url;
    if (v) return v;
  }
  return null;
}

/** Image URLs to try for the customer's copy, best first. CompanyCam's "web" size is only 400px, too small for a PDF page,
 *  so ask its resizer for 1600px (the size the app shrinks the rep's own photos to); markup version when there is one. */
export function importUrls(p: Photo): string[] {
  const big = pickUri(p, ['original_annotation', 'original']);
  const sized = big && /[?&]d=\d+x\d+/.test(big) ? big.replace(/([?&]d=)\d+x\d+/, '$11600x1600') : null;
  return [sized, pickUri(p, ['web_annotation', 'web'])].filter((u): u is string => !!u);
}
