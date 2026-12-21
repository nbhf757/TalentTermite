// "Send to CompanyCam" for the drawing (Nathan 2026-12-21). The app turns the drawing (outline, lengths, marks, notes)
// into a JPEG, uploads it to the rep's own rep-photos folder, and calls this with the customer's address; the picture
// becomes a photo on that home's CompanyCam job, tagged "Drawing". No job yet: it waits and the hourly retry adds it.
// Signed proposals send theirs from submit-proposal (same push.ts as ccpush.ts there).
//
// Request (signed-in Talent user): { action: 'send', path: '<user id>/<ms>-<n>.jpg', address, city?, caption?, project_id? }
//   -> { sent: true, project } | { held: true, note }
// Request (pg_cron, header x-sync-key = app_secrets.gps_sync): { action: 'retry' } -> { tried, sent }
// Deploy with verify_jwt off (the cron has no user); 'send' checks the user itself.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { pushDrawing, retryHeld } from './push.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-sync-key' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const OWN_JPG = /^[0-9a-f-]{36}\/\d{10,16}-\d{1,6}\.jpg$/i;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const token = Deno.env.get('COMPANYCAM_TOKEN');
    if (!token) return json({ error: 'CompanyCam is not connected.' }, 503);
    const b = await req.json().catch(() => ({})) as { action?: string; path?: string; address?: string; city?: string; caption?: string; project_id?: string };

    if (b.action === 'retry') {
      const { data: sec } = await admin.from('app_secrets').select('value').eq('key', 'gps_sync').maybeSingle();
      if (!sec?.value || req.headers.get('x-sync-key') !== sec.value) return json({ error: 'forbidden' }, 403);
      return json(await retryHeld(admin, token));
    }

    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: u } = await admin.auth.getUser(jwt);
    if (!u?.user) return json({ error: 'Sign in again.' }, 401);
    const { data: me } = await admin.from('profiles').select('active, full_name').eq('id', u.user.id).maybeSingle();
    if (!me?.active) return json({ error: 'Your login is not set up as a Talent user yet. Ask Nathan or John.' }, 403);

    if (b.action === 'send') {
      const path = String(b.path ?? '');
      if (!OWN_JPG.test(path) || !path.startsWith(`${u.user.id}/`)) return json({ error: 'Bad picture path.' }, 400);
      const address = String(b.address ?? '').trim().slice(0, 120);
      if (!address) return json({ error: 'Add the customer\'s address first, so the drawing goes to the right CompanyCam job.' }, 400);
      const caption = String(b.caption ?? '').trim().slice(0, 300) || `Drawing by ${me.full_name ?? 'rep'}`;
      return json(await pushDrawing(admin, token, { bucket: 'rep-photos', path, address, city: b.city ? String(b.city).slice(0, 60) : null,
        caption, projectId: b.project_id ? String(b.project_id) : null, userId: u.user.id }));
    }
    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
