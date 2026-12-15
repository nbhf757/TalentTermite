// Before/after photo check for crew leads (Nathan 2026-12-15: photo prompts, photos go to CompanyCam). For each of the
// crew's jobs today: the CompanyCam job at that address, how many photos were taken there today, the first and last
// photo times, and a link that opens the CompanyCam camera on that job. Read-only on CompanyCam (COMPANYCAM_TOKEN).
// Which jobs: whatever crew_game returns for the signed-in user (a lead sees only their own crew; the office can pass
// { crew }). Results are cached 10 minutes per appointment in crew_photo_check so page loads don't hit CompanyCam.
// Request: { crew?: string }   Response: { day, jobs: { [appointment_id]: { photos, first, last, url, camera } | { none: true } } }
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const API = 'https://api.companycam.com/v2';
const TTL_MS = 10 * 60 * 1000;

type Project = { id: string; name?: string | null; project_url?: string; capture_photo_deeplink?: string; address?: { street_address_1?: string; city?: string } };
type Photo = { id: string; captured_at: number; internal?: boolean };
type Visit = { id: string; day: string; crew: string; status: number; address?: string };

const words = (s: string) => s.toLowerCase().replace(/[^\w\s]/g, ' ').split(/\s+/).filter(Boolean);
const nyDay = (unix: number) => new Date(unix * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

async function cc(token: string, path: string): Promise<unknown> {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    if (r.status === 429) { await new Promise(res => setTimeout(res, 1000 * (i + 1))); continue; }
    if (!r.ok) throw new Error(`CompanyCam ${r.status}`);
    return r.json();
  }
  throw new Error('CompanyCam busy');
}

/** The CompanyCam job at this address: same house number and street name; a matching city breaks ties. */
async function findProject(token: string, address: string): Promise<Project | null> {
  const [street, city] = address.split(',').map(s => s.trim());
  const w = words(street ?? '');
  const name = w.slice(1).find(x => x.length >= 3);
  if (!name || !/^\d+[a-z]?$/.test(w[0] ?? '')) return null;
  const list = (await cc(token, `/projects?query=${encodeURIComponent(`${w[0]} ${name}`)}&per_page=25`)) as Project[];
  const hits = (list ?? []).filter(p => { const pw = words(p.address?.street_address_1 || p.name || ''); return pw[0] === w[0] && pw.includes(name); });
  const c = (city ?? '').toLowerCase();
  return hits.find(p => c && (p.address?.city ?? '').toLowerCase() === c) ?? hits[0] ?? null;
}

/** Photos taken at the job today (newest first from the API; stops once past today). */
async function todayPhotos(token: string, projectId: string, day: string): Promise<Photo[]> {
  const out: Photo[] = [];
  for (let page = 1; page <= 3; page++) {
    const batch = (await cc(token, `/projects/${projectId}/photos?per_page=100&page=${page}`)) as Photo[];
    if (!batch?.length) break;
    out.push(...batch.filter(p => !p.internal && nyDay(p.captured_at) === day));
    if (batch.length < 100 || batch.some(p => nyDay(p.captured_at) < day)) break;
  }
  return out;
}

const camera = (p: Project) => p.capture_photo_deeplink
  ?? `ccam://camera/${p.id}/${encodeURIComponent(btoa(p.address?.street_address_1 || p.name || ''))}`;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const auth = req.headers.get('Authorization') ?? '';
    const url = Deno.env.get('SUPABASE_URL')!;
    const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const token = Deno.env.get('COMPANYCAM_TOKEN');
    if (!token) return json({ error: 'CompanyCam is not connected.' }, 503);
    const body = await req.json().catch(() => ({})) as { crew?: string };

    // crew_game decides which crew this user may see (a lead: only their own).
    const g = await user.rpc('crew_game', { p_crew: body.crew ?? null });
    if (g.error) return json({ error: g.error.message }, 403);
    const game = g.data as { crew: string; today: string; visits: Visit[] };
    const jobs = game.visits.filter(v => v.crew === game.crew && v.day === game.today && (v.status === 0 || v.status === 1) && v.address);

    const ids = jobs.map(v => v.id);
    const { data: cached } = await admin.from('crew_photo_check').select('*').in('appointment_id', ids.length ? ids : ['-']).eq('day', game.today);
    const byId = new Map((cached ?? []).map(r => [r.appointment_id as string, r]));
    const projects = new Map<string, Project | null>(); // address -> project (two visits at one house share it)
    const out: Record<string, unknown> = {};
    for (const v of jobs) {
      let row = byId.get(v.id);
      if (!row || Date.now() - new Date(row.checked_at).getTime() > TTL_MS) {
        if (!projects.has(v.address!)) projects.set(v.address!, await findProject(token, v.address!));
        const p = projects.get(v.address!);
        const photos = p ? await todayPhotos(token, p.id, game.today) : [];
        const times = photos.map(x => x.captured_at).sort((a, b) => a - b);
        row = { appointment_id: v.id, day: game.today, project_id: p?.id ?? null, project_url: p?.project_url ?? null, camera: p ? camera(p) : null,
          photos: photos.length, first_at: times.length ? new Date(times[0] * 1000).toISOString() : null,
          last_at: times.length ? new Date(times[times.length - 1] * 1000).toISOString() : null, checked_at: new Date().toISOString() };
        await admin.from('crew_photo_check').upsert(row);
      }
      out[v.id] = row.project_id ? { photos: row.photos, first: row.first_at, last: row.last_at, url: row.project_url, camera: row.camera } : { none: true };
    }
    return json({ day: game.today, jobs: out });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
