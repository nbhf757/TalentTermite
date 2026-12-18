// Short-stop digest (Nathan 2026-12-15): one email each weekday at 6 PM ET listing every FieldRoutes stop completed in
// under 15 minutes that day (any service, any crew, pest tech or rep), grouped by person, with GPS minutes when the
// truck has a match (short_stops_gps: own-truck check + reason when none; GPS pulled for all trucks at 5:40 PM). Recipients and the minute limit: sched_settings 'short_stops'. Nothing is sent on a day with none.
// Called only by pg_cron (short_stops_fire) with header x-sync-key = app_secrets.gps_sync; deployed with verify_jwt = false.
// Body { day?: 'YYYY-MM-DD', dry?: true } (dry returns the email without sending). Read-only toward FieldRoutes.
// Secrets: MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, MAIL_FROM (same Microsoft Graph sender as proposals).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { digestEmail, type ShortStop } from './email.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function msToken() {
  const tenant = Deno.env.get('MS_TENANT_ID'), id = Deno.env.get('MS_CLIENT_ID'), secret = Deno.env.get('MS_CLIENT_SECRET');
  if (!tenant || !id || !secret) throw new Error('Email is not set up.');
  const r = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: secret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`Microsoft sign-in failed (${r.status})`);
  return d.access_token as string;
}

Deno.serve(async req => {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: sec } = await db.from('app_secrets').select('value').eq('key', 'gps_sync').maybeSingle();
  if (!sec?.value || req.headers.get('x-sync-key') !== sec.value) return new Response('forbidden', { status: 403 });
  try {
    const body = await req.json().catch(() => ({}));
    const day: string = body.day ?? new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const { data: s } = await db.from('sched_settings').select('value').eq('key', 'short_stops').maybeSingle();
    const to = ((s?.value?.to ?? []) as string[]).filter(Boolean);
    const limit = Number(s?.value?.minutes ?? 15);
    const { data: stops, error } = await db.rpc('short_stops_gps', { p_day: day });
    if (error) throw new Error(error.message);
    const list = (stops ?? []) as ShortStop[];
    const mail = digestEmail(day, limit, list);
    if (body.dry) return json({ day, stops: list.length, to, ...mail });
    if (!list.length) return json({ day, stops: 0, sent: false });

    const { data: done } = await db.from('short_stop_digests').select('day').eq('day', day).maybeSingle();
    if (done) return json({ day, stops: list.length, sent: false, note: 'already sent' });

    let result: Record<string, unknown>;
    const from = Deno.env.get('MAIL_FROM');
    if (!to.length || !from) result = { ok: false, note: 'No recipients or sender set.' };
    else {
      const token = await msToken();
      const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(from)}/sendMail`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ saveToSentItems: true, message: {
          subject: mail.subject, body: { contentType: 'HTML', content: mail.html },
          toRecipients: to.map(address => ({ emailAddress: { address } })),
        } }),
      });
      result = r.ok ? { ok: true, to } : { ok: false, note: `Email failed (${r.status})`, body: (await r.text()).slice(0, 300) };
    }
    await db.from('short_stop_digests').upsert({ day, stops: list.length, result, sent_at: new Date().toISOString() });
    return json({ day, stops: list.length, ...result });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
