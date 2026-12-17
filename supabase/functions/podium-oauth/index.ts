// One-time Podium connection for review texts (Nathan 2026-12-16). Nathan opens
//   <SUPABASE_URL>/functions/v1/podium-oauth?k=<app_secrets.podium_setup>
// -> Podium's approve screen -> back here with ?code -> we swap it for tokens, keep the refresh token in
// app_secrets 'podium_refresh', read the Podium locations and set sched_settings reviews.podium_location
// {foundation, pest} by name. The setup key is single-use (deleted on success).
// Secrets: PODIUM_CLIENT_ID, PODIUM_CLIENT_SECRET. Podium app redirect URI = <SUPABASE_URL>/functions/v1/podium-oauth
// Deployed with verify_jwt = false (a browser redirect carries no Supabase token); the setup key guards it.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

// Supabase serves function responses on its own domain as plain text (no HTML), so pages are plain text.
const page = (title: string, body: string, status = 200) => new Response(
  `${title}\n\n${body.replace(/<br>/g, '\n').replace(/<li>/g, '- ').replace(/<\/(p|li|ul)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')}`,
  { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const SCOPES = 'read_locations read_messages write_messages read_contacts write_contacts';

Deno.serve(async req => {
  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const id = Deno.env.get('PODIUM_CLIENT_ID'), secret = Deno.env.get('PODIUM_CLIENT_SECRET');
  if (!id || !secret) return page('Podium keys missing', '<p>Save PODIUM_CLIENT_ID and PODIUM_CLIENT_SECRET as Supabase Edge Function secrets first.</p>', 400);
  const redirect = `${url}/functions/v1/podium-oauth`;
  const q = new URL(req.url).searchParams;
  const get = async (k: string) => (await admin.from('app_secrets').select('value').eq('key', k).maybeSingle()).data?.value as string | undefined;

  // Health check (x-sync-key = app_secrets gps_sync): refresh the token and count locations; sends nothing.
  if (q.get('check') && req.headers.get('x-sync-key') && req.headers.get('x-sync-key') === await get('gps_sync')) {
    const refresh = await get('podium_refresh');
    const r = await fetch('https://api.podium.com/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: id, client_secret: secret, grant_type: 'refresh_token', refresh_token: refresh }) });
    const t = await r.json().catch(() => null);
    if (!r.ok || !t?.access_token) return Response.json({ ok: false, step: 'refresh', status: r.status });
    if (t.refresh_token && t.refresh_token !== refresh) await admin.from('app_secrets').upsert({ key: 'podium_refresh', value: t.refresh_token });
    const lr = await fetch('https://api.podium.com/v4/locations', { headers: { Authorization: `Bearer ${t.access_token}` } });
    const lj = await lr.json().catch(() => null);
    return Response.json({ ok: lr.ok, locations: (lj?.data ?? []).length, rotated: !!t.refresh_token && t.refresh_token !== refresh });
  }

  // Step 1: start (guarded by the setup key)
  if (!q.get('code')) {
    const key = await get('podium_setup');
    if (!key || q.get('k') !== key) return page('Link expired', '<p>This setup link is not valid. Ask Claude for a new one.</p>', 403);
    const state = crypto.randomUUID().replace(/-/g, '');
    await admin.from('app_secrets').upsert({ key: 'podium_state', value: state });
    const auth = `https://api.podium.com/oauth/authorize?client_id=${encodeURIComponent(id)}&redirect_uri=${encodeURIComponent(redirect)}&scope=${encodeURIComponent(SCOPES)}&state=${state}`;
    return new Response(null, { status: 302, headers: { Location: auth, 'Cache-Control': 'no-store' } });
  }

  // Step 2: Podium sent us back
  if (!q.get('state') || q.get('state') !== await get('podium_state')) return page('Something went wrong', '<p>The sign-in check did not match. Start again from the setup link.</p>', 400);
  const r = await fetch('https://api.podium.com/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: id, client_secret: secret, grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirect }) });
  const t = await r.json().catch(() => null);
  if (!r.ok || !t?.refresh_token) return page('Podium said no', `<p>Podium did not give us a token (${r.status}).</p><pre>${esc(JSON.stringify(t ?? {}).slice(0, 400))}</pre>`, 502);
  await admin.from('app_secrets').upsert({ key: 'podium_refresh', value: t.refresh_token });
  await admin.from('app_secrets').delete().in('key', ['podium_state', 'podium_setup']);

  // Locations -> which one is Foundation, which is Pest
  let locs: { uid: string; name: string }[] = [];
  try {
    const lr = await fetch('https://api.podium.com/v4/locations', { headers: { Authorization: `Bearer ${t.access_token}` } });
    const lj = await lr.json();
    locs = ((lj?.data ?? []) as Record<string, string>[]).map(l => ({ uid: l.uid, name: l.name ?? l.displayName ?? '' }));
  } catch { /* shown below */ }
  const pick = (re: RegExp) => locs.find(l => re.test(l.name))?.uid;
  const only = locs.length === 1 ? locs[0].uid : null; // one shared Podium number: use it for both
  const map = { foundation: pick(/foundation/i) ?? only, pest: pick(/pest|termite/i) ?? only };
  const { data: st } = await admin.from('sched_settings').select('value').eq('key', 'reviews').maybeSingle();
  if (st) await admin.from('sched_settings').update({ value: { ...st.value, podium_location: map, podium_locations: locs } }).eq('key', 'reviews');
  return page('Podium is connected',
    `<p>Review texts will go out from Talent's Podium number.</p><p><b>Locations found:</b></p><ul>${locs.map(l => `<li>${esc(l.name)}</li>`).join('') || '<li>none</li>'}</ul>`
    + `<p>Foundation: ${esc(locs.find(l => l.uid === map.foundation)?.name ?? 'not matched')}<br>Pest: ${esc(locs.find(l => l.uid === map.pest)?.name ?? 'not matched')}</p><p>You can close this page.</p>`);
});
