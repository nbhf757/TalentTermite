// CompanyCam photos of this property while building a proposal (Nathan 2026-12-21): the rep or inspector sees the photos
// already in CompanyCam for the customer's address, checks the ones to put on the proposal (or WDI pre-listing report),
// and they become "Photos for the customer" (rep photos) with the CompanyCam note filled in. Read-only on CompanyCam
// (COMPANYCAM_TOKEN). The checked photos are copied into the private rep-photos bucket under the user's own folder, so
// submit-proposal / submit-wdi build the PDF from them exactly as they do for photos taken in the app.
//
// Request (signed-in Talent user):
//   { action: 'list', address, city? }      -> { project, photos } for the CompanyCam job at that address, or { none: true }
//   { action: 'list', project_id }          -> same, for a job the rep picked by hand
//   { action: 'search', query }             -> { projects } (when the address didn't match)
//   { action: 'import', project_id, photo_ids } -> { photos: [{ id, path, note, cc }] }
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { photoNote, findProject, importUrls, pickUri, type Project, type Photo } from './match.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const API = 'https://api.companycam.com/v2';
const MAX_LIST = 200;   // newest photos shown in the picker
const MAX_IMPORT = 12;  // same cap as rep photos (MAX_REP_PHOTOS in the app)

async function cc(token: string, path: string): Promise<unknown> {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    if (r.status === 429) { await new Promise(res => setTimeout(res, 1000 * (i + 1))); continue; }
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`CompanyCam ${r.status}`);
    return r.json();
  }
  throw new Error('CompanyCam is busy. Try again in a minute.');
}

const projectOut = (p: Project) => ({
  id: String(p.id), name: p.name ?? '', url: p.project_url ?? null,
  address: [p.address?.street_address_1, p.address?.city].filter(Boolean).join(', '),
});

async function photosOf(token: string, projectId: string) {
  const out: Photo[] = [];
  for (let page = 1; page <= MAX_LIST / 100; page++) {
    const batch = (await cc(token, `/projects/${encodeURIComponent(projectId)}/photos?per_page=100&page=${page}`)) as Photo[] | null;
    if (!batch?.length) break;
    out.push(...batch.filter(p => !p.internal));
    if (batch.length < 100) break;
  }
  const ms = (p: Photo) => typeof p.captured_at === 'number' ? p.captured_at * 1000 : Date.parse(String(p.captured_at)) || 0;
  return out.sort((a, b) => ms(b) - ms(a)).slice(0, MAX_LIST).map(p => ({
    id: String(p.id), at: new Date(ms(p)).toISOString(), by: p.creator_name ?? '',
    note: photoNote(p), thumb: pickUri(p, ['thumbnail_annotation', 'thumbnail', 'web_annotation', 'web']),
    web: pickUri(p, ['web_annotation', 'web', 'original']),
  })).filter(p => p.thumb && p.web);
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: u } = await admin.auth.getUser(jwt);
    if (!u?.user) return json({ error: 'Sign in again.' }, 401);
    const { data: me } = await admin.from('profiles').select('active, role').eq('id', u.user.id).maybeSingle();
    if (!me?.active) return json({ error: 'Your login is not set up as a Talent user yet. Ask Nathan or John.' }, 403);
    const token = Deno.env.get('COMPANYCAM_TOKEN');
    if (!token) return json({ error: 'CompanyCam is not connected.' }, 503);

    const b = await req.json().catch(() => ({})) as {
      action?: string; address?: string; city?: string; project_id?: string; query?: string; photo_ids?: string[];
    };

    if (b.action === 'search') {
      const q = (b.query ?? '').trim().slice(0, 80);
      if (q.length < 3) return json({ projects: [] });
      const list = (await cc(token, `/projects?query=${encodeURIComponent(q)}&per_page=15`)) as Project[] | null;
      return json({ projects: (list ?? []).map(projectOut) });
    }

    if (b.action === 'list') {
      let p: Project | null = null;
      if (b.project_id) p = (await cc(token, `/projects/${encodeURIComponent(String(b.project_id))}`)) as Project | null;
      else if (b.address) {
        const list = async (q: string) => ((await cc(token, `/projects?query=${encodeURIComponent(q)}&per_page=25`)) as Project[] | null) ?? [];
        p = await findProject(list, b.address, b.city ?? null);
      }
      if (!p) return json({ none: true });
      return json({ project: projectOut(p), photos: await photosOf(token, String(p.id)) });
    }

    if (b.action === 'import') {
      const pid = String(b.project_id ?? '');
      const ids = [...new Set((b.photo_ids ?? []).map(String))].filter(x => /^\d{1,15}$/.test(x)).slice(0, MAX_IMPORT);
      if (!/^\d{1,15}$/.test(pid) || !ids.length) return json({ error: 'Pick at least one photo.' }, 400);
      const base = Date.now();
      const out: { id: string; path: string; note: string; cc: string }[] = [];
      for (const [i, id] of ids.entries()) {
        const ph = (await cc(token, `/photos/${id}`)) as (Photo & { project_id?: string | number }) | null;
        if (!ph || String(ph.project_id) !== pid) continue; // only photos from the job the rep was looking at
        let bytes: Uint8Array | null = null;
        for (const src of importUrls(ph)) {
          const img = await fetch(src).catch(() => null);
          if (!img?.ok || !(img.headers.get('content-type') ?? 'image/').startsWith('image/')) continue;
          const b = new Uint8Array(await img.arrayBuffer());
          if (b.length > 1000 && b.length < 6_000_000) { bytes = b; break; }
        }
        if (!bytes) continue;
        const rid = `${base}-${i + 1}`;
        const path = `${u.user.id}/${rid}.jpg`; // same shape as photos the rep takes in the app (REP_DOC_PATH)
        const up = await admin.storage.from('rep-photos').upload(path, bytes, { contentType: 'image/jpeg', upsert: true });
        if (up.error) throw new Error(up.error.message);
        out.push({ id: rid, path, note: photoNote(ph), cc: id });
      }
      if (!out.length) return json({ error: "Couldn't copy those photos from CompanyCam. Try again." }, 502);
      return json({ photos: out });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
