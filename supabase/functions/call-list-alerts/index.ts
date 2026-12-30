// John's follow-up alerts, one email each weekday morning (Nathan 2026-12-29). Called by pg_cron every 20 minutes with x-sync-key =
// app_secrets.gps_sync, and acts only in the 8 AM ET hour; verify_jwt off. Sends nothing while the call list is off, or when nobody is late.
// Body: { dry: true } returns the email without sending; { preview_to } sends it to that address only. Neither records anything.
// Recipients: sched_settings.call_list.alerts.to. Secrets: MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, MAIL_FROM.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { alertEmail, notReadEmail, type AlertRow } from './email.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const env = (k: string) => Deno.env.get(k) ?? '';

async function send(to: string[], mail: { subject: string; html: string }) {
  const t = await fetch(`https://login.microsoftonline.com/${env('MS_TENANT_ID')}/oauth2/v2.0/token`, { method: 'POST',
    body: new URLSearchParams({ client_id: env('MS_CLIENT_ID'), client_secret: env('MS_CLIENT_SECRET'), scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }) });
  if (!t.ok) throw new Error(`Microsoft sign-in failed (${t.status})`);
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(env('MAIL_FROM'))}/sendMail`, { method: 'POST',
    headers: { Authorization: `Bearer ${(await t.json()).access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ saveToSentItems: true, message: { subject: mail.subject, body: { contentType: 'HTML', content: mail.html }, toRecipients: to.map(address => ({ emailAddress: { address } })) } }) });
  if (!r.ok) throw new Error(`Email failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
}

Deno.serve(async req => {
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const { data: sec } = await db.from('app_secrets').select('value').eq('key', 'gps_sync').maybeSingle();
  if (!sec?.value || req.headers.get('x-sync-key') !== sec.value) return new Response('forbidden', { status: 403 });
  try {
    const body = await req.json().catch(() => ({}));
    const { data: a, error } = await db.rpc('call_list_alert_rows');
    if (error) throw new Error(error.message);
    const rows = a.rows as AlertRow[], to = ((a.to ?? []) as string[]).filter(Boolean);
    if (body.dry) return json({ ...a, mail: alertEmail(a) });
    if (body.preview_to) { const m = alertEmail(a); await send([body.preview_to], { ...m, subject: `[Preview] ${m.subject}` }); return json({ ok: true, preview: rows.length }); }
    if (!a.on || !to.length) return json({ ok: true, skipped: 'off' });
    if (Number(a.hour) !== 8) return json({ ok: true, skipped: 'not 8 AM' });
    if (!a.start) { // first morning: everything already late is the backlog, counted but never listed
      const { data: s, error: e1 } = await db.from('sched_settings').select('value').eq('key', 'call_list').single();
      if (e1) throw new Error(e1.message);
      const { error: e2 } = await db.from('sched_settings').update({ value: { ...s.value, alerts: { ...s.value.alerts, start: a.today } } }).eq('key', 'call_list');
      if (e2) throw new Error(e2.message);
    }
    if (!rows.length) return json({ ok: true, skipped: 'nobody new is late' });
    if (!a.ready) {
      if (Number(a.minute) < 40) return json({ ok: false, waiting: 'Podium not read yet' });
      await send(to, notReadEmail(rows.length));
      return json({ ok: false, note: 'Podium not read, told John' });
    }
    // Record first, so two runs never send the same customer twice; take it back if the email fails.
    const { data: mine, error: e } = await db.from('call_list_alerts').upsert(rows.map(r => ({ key: r.key, kind: r.kind, deadline: r.deadline, rep: r.rep })),
      { onConflict: 'key,kind,deadline', ignoreDuplicates: true }).select('key, kind, deadline');
    if (e) throw new Error(e.message);
    const got = new Set((mine ?? []).map(m => `${m.key}|${m.kind}`)), fresh = rows.filter(r => got.has(`${r.key}|${r.kind}`));
    if (!fresh.length) return json({ ok: true, skipped: 'already sent' });
    try { await send(to, alertEmail({ ...a, rows: fresh })); }
    catch (err) {
      for (const m of mine ?? []) await db.from('call_list_alerts').delete().match(m);
      throw err;
    }
    return json({ ok: true, sent: fresh.length });
  } catch (e) { return json({ ok: false, error: (e as Error).message }, 500); }
});
