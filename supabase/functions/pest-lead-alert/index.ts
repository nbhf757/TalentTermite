// "Tech saw something" alert (Nathan 2026-12-15). After a pest tech saves a lead in the app (table pest_leads, photos in
// the private pest-leads bucket), the app calls this with { id }. It emails the people in sched_settings
// pest_game.alert_to from the office mailbox (same Microsoft Graph sender as proposals), photos attached, and stores the
// result on the lead. Read-only toward FieldRoutes.
// Secrets: MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, MAIL_FROM (already set for submit-proposal).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { FINDING_LABELS, leadEmail } from './email.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const MAX_ATTACH = 3_000_000;

async function msToken() {
  const tenant = Deno.env.get('MS_TENANT_ID'), id = Deno.env.get('MS_CLIENT_ID'), secret = Deno.env.get('MS_CLIENT_SECRET');
  if (!tenant || !id || !secret) return null;
  const r = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: secret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`Microsoft sign-in failed (${r.status})`);
  return d.access_token as string;
}

function b64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { id } = await req.json();
    if (!id) return json({ error: 'id required' }, 400);
    const url = Deno.env.get('SUPABASE_URL')!;
    // Read the lead as the caller: RLS means only its author (or the office) can trigger its alert.
    const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: lead, error } = await asUser.from('pest_leads').select('*').eq('id', id).maybeSingle();
    if (error || !lead) return json({ error: 'Lead not found' }, 404);
    const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    if (lead.alert?.ok) return json({ ok: true, already: true });

    const { data: s } = await db.from('sched_settings').select('value').eq('key', 'pest_game').maybeSingle();
    const to = ((s?.value?.alert_to ?? []) as string[]).filter(Boolean);
    const attachments: { name: string; contentType: string; contentBytes: string }[] = [];
    let size = 0;
    for (const [i, path] of (lead.photos as string[]).entries()) {
      const { data: blob } = await db.storage.from('pest-leads').download(path);
      if (!blob) continue;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (size + bytes.length > MAX_ATTACH) break;
      size += bytes.length;
      attachments.push({ name: `photo-${i + 1}.jpg`, contentType: blob.type || 'image/jpeg', contentBytes: b64(bytes) });
    }
    const appUrl = (Deno.env.get('APP_URL') || 'https://talenttermite.netlify.app').replace(/\/+$/, '');
    const mail = leadEmail(lead, appUrl, FINDING_LABELS);

    let result: Record<string, unknown>;
    const from = Deno.env.get('MAIL_FROM');
    const token = await msToken().catch(e => { result = { ok: false, note: (e as Error).message }; return null; });
    if (!to.length) result = { ok: false, note: 'No one is set to get these alerts (pest_game.alert_to).' };
    else if (!token || !from) result ??= { ok: false, note: 'Email is not set up.' };
    else {
      const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(from)}/sendMail`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ saveToSentItems: true, message: {
          subject: mail.subject, body: { contentType: 'HTML', content: mail.html },
          toRecipients: to.map(address => ({ emailAddress: { address } })),
          attachments: attachments.map(a => ({ '@odata.type': '#microsoft.graph.fileAttachment', ...a })),
        } }),
      });
      result = r.ok ? { ok: true, to, photos: attachments.length } : { ok: false, note: `Email failed (${r.status})`, body: (await r.text()).slice(0, 300) };
    }
    await db.from('pest_leads').update({ alert: { ...result!, at: new Date().toISOString() } }).eq('id', id);
    return json(result!);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
