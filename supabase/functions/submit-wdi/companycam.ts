// CompanyCam photos for the WDI email (Nathan 2026-12-03: photos live in CompanyCam; the office used to attach the photo
// report by hand). Finds the job by property address and returns that day's photos. CompanyCam's API has no photo-report
// download, so submit-wdi lays the photos out in its own PDF. Read-only token in the COMPANYCAM_TOKEN secret.
// API v2 (https://api.companycam.com/v2) works today; CompanyCam points to public_api/v1 as its successor.
const API = 'https://api.companycam.com/v2';

export type CcProject = { id: string; name?: string | null; project_url?: string; address?: { street_address_1?: string; city?: string } };
export type CcPhoto = { id: string; captured_at: number; internal?: boolean; description?: unknown; uris: { type: string; url: string }[] };
type Get = (path: string) => Promise<unknown>;

export const ccGet = (token: string): Get => async (path: string) => {
  const r = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  if (!r.ok) throw new Error(`CompanyCam ${r.status}`);
  return r.json();
};

const words = (s: string) => s.toLowerCase().replace(/[^\w\s]/g, ' ').split(/\s+/).filter(Boolean);

/** The CompanyCam job at this address: same house number and street name; a matching city breaks ties. */
export async function findProject(get: Get, street: string, city: string | null): Promise<CcProject | null> {
  const w = words(street);
  const name = w.slice(1).find(x => x.length >= 3);
  if (!name || !/^\d+[a-z]?$/.test(w[0] ?? '')) return null;
  const list = (await get(`/projects?query=${encodeURIComponent(`${w[0]} ${name}`)}&per_page=25`)) as CcProject[];
  const hits = (list ?? []).filter(p => {
    const pw = words(p.address?.street_address_1 || p.name || '');
    return pw[0] === w[0] && pw.includes(name);
  });
  const c = (city ?? '').trim().toLowerCase();
  return hits.find(p => c && (p.address?.city ?? '').trim().toLowerCase() === c) ?? hits[0] ?? null;
}

/** YYYY-MM-DD of a unix time, in Talent's time zone. */
export const nyDay = (unixSeconds: number) => new Date(unixSeconds * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

/** Photos taken at the job on the inspection day (day null = any day), not internal ones, oldest first, at most `max`. */
export async function dayPhotos(get: Get, projectId: string, day: string | null, max = 40): Promise<CcPhoto[]> {
  const out: CcPhoto[] = [];
  for (let page = 1; page <= 5; page++) {
    const batch = (await get(`/projects/${projectId}/photos?per_page=100&page=${page}`)) as CcPhoto[];
    if (!batch?.length) break;
    out.push(...batch.filter(p => !p.internal && (day === null || nyDay(p.captured_at) === day)));
    if (batch.length < 100) break;
  }
  // Any day: the newest `max`, shown oldest first.
  const newest = [...out].sort((a, b) => b.captured_at - a.captured_at).slice(0, max);
  return (day === null ? newest : out).sort((a, b) => a.captured_at - b.captured_at).slice(0, max);
}

/** Web-size image (with the inspector's markup when there is any). */
export const photoUrl = (p: CcPhoto) =>
  (p.uris.find(u => u.type === 'web_annotation') ?? p.uris.find(u => u.type === 'web') ?? p.uris.find(u => u.type === 'original'))?.url ?? null;

export const caption = (p: CcPhoto) => {
  const d = p.description as unknown;
  const text = typeof d === 'string' ? d : (d && typeof d === 'object' && typeof (d as { text?: unknown }).text === 'string') ? (d as { text: string }).text : '';
  const time = new Date(p.captured_at * 1000).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
  return text.trim() ? `${time} - ${text.trim()}` : time;
};
