// Copies one how-to video from the FS-Talent team drive into Help > Videos (Nathan 2026-12-29). Server-only: called with
// header x-sync-key = app_secrets 'add_help_video'. People add videos in the app instead (Help > Videos > Add a video).
// Body: { item_id, title, about?, roles?, seconds?, sort? }. Calling again for the same item replaces the file and text.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const DRIVE = Deno.env.get('PAST_WORK_DRIVE') ?? 'b!JO3GVT63nUWvl-hG-LjdtpSqbGtI8kVBghtN9fv9NbO9QjYfM4FJQp135XMR3CzN';
const MAX = 50 * 1024 * 1024;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function msToken() {
  const tenant = Deno.env.get('MS_TENANT_ID'), id = Deno.env.get('MS_CLIENT_ID'), secret = Deno.env.get('MS_CLIENT_SECRET');
  if (!tenant || !id || !secret) throw new Error('Microsoft app secrets are not set.');
  const r = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: secret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`Microsoft sign-in failed (${r.status})`);
  return d.access_token as string;
}

Deno.serve(async req => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: k } = await db.from('app_secrets').select('value').eq('key', 'add_help_video').maybeSingle();
  if (!k?.value || req.headers.get('x-sync-key') !== k.value) return json({ error: 'Not allowed' }, 401);
  try {
    const b = await req.json() as { item_id?: string; title?: string; about?: string; roles?: string[]; seconds?: number; sort?: number };
    if (!b.item_id || !/^[A-Z0-9]+$/i.test(b.item_id) || !b.title?.trim()) return json({ error: 'item_id and title are needed' }, 400);
    const r = await fetch(`https://graph.microsoft.com/v1.0/drives/${DRIVE}/items/${b.item_id}/content`, { headers: { Authorization: `Bearer ${await msToken()}` } });
    if (!r.ok) throw new Error(`SharePoint download failed (${r.status})`);
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes.length > MAX) throw new Error('That video is over 50 MB.');
    // An MP4 or MOV has "ftyp" at byte 4; anything else (an error page, a document) is refused.
    if (new TextDecoder().decode(bytes.slice(4, 8)) !== 'ftyp') throw new Error('That file is not an MP4 or MOV video.');
    const path = `sp-${b.item_id}.mp4`;
    const up = await db.storage.from('help-videos').upload(path, bytes, { contentType: 'video/mp4', upsert: true });
    if (up.error) throw new Error(up.error.message);
    const { error } = await db.from('help_videos').upsert({ title: b.title.trim(), about: b.about ?? '', roles: b.roles ?? [], file_path: path,
      seconds: b.seconds ?? null, sort: b.sort ?? 0 }, { onConflict: 'file_path' });
    if (error) throw new Error(error.message);
    return json({ ok: true, path, bytes: bytes.length });
  } catch (e) { return json({ ok: false, error: (e as Error).message }, 500); }
});
