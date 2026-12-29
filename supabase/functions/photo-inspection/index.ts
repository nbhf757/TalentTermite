// Photos draft the inspection (Nathan 2026-12-24, "Do it!"): reads the CompanyCam photos of this home's latest visit and
// drafts the answers photos can settle. The rep confirms each one in the app; nothing is filled in or saved here.
// Read-only on CompanyCam (COMPANYCAM_TOKEN). The Anthropic key is a Supabase secret (ANTHROPIC_API_KEY), never in the app.
//
// Request (John or Tyler while they test it): { address, city? } or { project_id }
// Response: { none: true } when CompanyCam has no job there, { empty: true, project } when the job has no photos, or
//   { project, day, taken, read, answers, meters, look }   (see Draft in read.ts)
import Anthropic from 'npm:@anthropic-ai/sdk@1.6.0';
import { encodeBase64 } from 'jsr:@std/encoding@1/base64';
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { findProject, pickUri, type Photo, type Project } from './match.ts';
import { clean, latestVisit, MODEL, PROMPT, readUrls, SCHEMA, TESTERS, type Shot } from './read.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const API = 'https://api.companycam.com/v2';
const MAX_BYTES = 18_000_000; // all photos together, under the API's 32 MB request limit once base64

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

type Img = { shot: Shot; type: string; data: Uint8Array };
async function download(p: Photo): Promise<Img | null> {
  for (const src of readUrls(p)) {
    const r = await fetch(src, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
    const type = (r?.headers.get('content-type') ?? '').split(';')[0];
    if (!r?.ok || !['image/jpeg', 'image/png', 'image/webp'].includes(type)) { await r?.body?.cancel(); continue; }
    const data = new Uint8Array(await r.arrayBuffer());
    if (data.length < 1000 || data.length > 4_000_000) continue;
    const web = pickUri(p, ['web_annotation', 'web', 'original']) ?? src;
    return { shot: { id: String(p.id), thumb: pickUri(p, ['thumbnail_annotation', 'thumbnail']) ?? web, web }, type, data };
  }
  return null;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: u } = await admin.auth.getUser(jwt);
    if (!u?.user) return json({ error: 'Sign in again.' }, 401);
    const { data: me } = await admin.from('profiles').select('active').eq('id', u.user.id).maybeSingle();
    if (!me?.active) return json({ error: 'Your login is not set up as a Talent user yet. Ask Nathan or John.' }, 403);
    if (!TESTERS.includes((u.user.email ?? '').toLowerCase())) return json({ error: 'Photo reading is only on for John and Tyler while they test it.' }, 403);
    const token = Deno.env.get('COMPANYCAM_TOKEN'), apiKey = Deno.env.get('ANTHROPIC_API_KEY');
    if (!token) return json({ error: 'CompanyCam is not connected.' }, 503);
    if (!apiKey) return json({ error: 'Photo reading is not turned on yet (the office needs to add the AI key).' }, 503);

    const b = await req.json().catch(() => ({})) as { address?: string; city?: string; project_id?: string };
    let p: Project | null = null;
    if (b.project_id) {
      if (!/^\d{1,15}$/.test(String(b.project_id))) return json({ error: 'Pick a CompanyCam job.' }, 400);
      p = (await cc(token, `/projects/${b.project_id}`)) as Project | null;
    } else if (b.address) {
      const list = async (q: string) => ((await cc(token, `/projects?query=${encodeURIComponent(q)}&per_page=25`)) as Project[] | null) ?? [];
      p = await findProject(list, b.address, b.city ?? null);
    }
    if (!p) return json({ none: true });
    const project = { id: String(p.id), name: p.name ?? p.address?.street_address_1 ?? '', url: p.project_url ?? null };

    const all = ((await cc(token, `/projects/${encodeURIComponent(project.id)}/photos?per_page=100&page=1`)) as Photo[] | null) ?? [];
    const visit = latestVisit(all);
    if (!visit.photos.length) return json({ empty: true, project });

    const got: (Img | null)[] = [];
    for (let i = 0; i < visit.photos.length; i += 10) got.push(...await Promise.all(visit.photos.slice(i, i + 10).map(download)));
    let bytes = 0;
    const imgs = got.filter((x): x is Img => !!x).filter(x => (bytes += x.data.length) <= MAX_BYTES);
    if (!imgs.length) return json({ error: "Couldn't open the photos from CompanyCam. Try again." }, 502);

    // Supabase drops a request with no reply after 150 seconds, so give up before that and say so.
    const client = new Anthropic({ apiKey, timeout: 110_000, maxRetries: 0 });
    // deno-lint-ignore no-explicit-any
    const res: any = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: [
        ...imgs.flatMap((x, i) => [
          { type: 'text', text: `Photo ${i + 1}` },
          { type: 'image', source: { type: 'base64', media_type: x.type, data: encodeBase64(x.data) } },
        ]),
        { type: 'text', text: PROMPT },
      ] }],
      // deno-lint-ignore no-explicit-any
    } as any);
    if (res.stop_reason !== 'end_turn') {
      console.error(JSON.stringify({ event: 'photo-inspection', stop: res.stop_reason }));
      return json({ error: 'The photos could not be read this time. Try again, or answer by hand.' }, 422);
    }
    // deno-lint-ignore no-explicit-any
    const out = clean(JSON.parse((res.content as any[]).filter(x => x.type === 'text').map(x => x.text).join('')), imgs.map(x => x.shot));
    console.log(JSON.stringify({ event: 'photo-inspection', photos: imgs.length, answers: out.answers.length, look: out.look.length, model: res.model, usage: res.usage }));
    return json({ project, day: visit.day, taken: visit.total, read: imgs.length, ...out });
  } catch (e) {
    console.error('photo-inspection', (e as Error).message);
    if (e instanceof Anthropic.APIConnectionTimeoutError) return json({ error: 'Reading the photos took too long. Try again.' }, 504);
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'Photo reading is busy. Try again in a minute.' }, 429);
    if (e instanceof Anthropic.APIError) return json({ error: 'The photos could not be read right now. Try again, or answer by hand.' }, 502);
    return json({ error: (e as Error).message }, 500);
  }
});
