// Monday open-proposals email (John Tessier's feedback, Dec 18 2026): each sales rep gets their open proposals grouped
// 30 / 60 / 90 / 90+ days, with John copied (sched_settings 'rep_open_proposals': { cc: [...], to_no_email: [...] }).
// A rep with no app login email: the list goes to the cc people only. Called by pg_cron with x-sync-key =
// app_secrets.gps_sync; verify_jwt off. Body { dry?: true, preview_to?: 'a@b.com' } (preview: every rep's email to
// that address only, nothing logged). Once a week per rep (rep_open_proposal_emails). Read-only toward everything else.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { repEmail, type OpenRow } from './email.ts';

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
    const { data: s } = await db.from('sched_settings').select('value').eq('key', 'rep_open_proposals').maybeSingle();
    const cc = ((s?.value?.cc ?? []) as string[]).filter(Boolean);
    const { data, error } = await db.rpc('rep_open_proposals');
    if (error) throw new Error(error.message);
    const byRep = new Map<string, OpenRow[]>();
    for (const r of (data ?? []) as OpenRow[]) byRep.set(r.employee_id, [...(byRep.get(r.employee_id) ?? []), r]);
    const week = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const from = Deno.env.get('MAIL_FROM');
    const token = body.dry ? null : await msToken();
    const out: Record<string, unknown>[] = [];
    for (const [emp, rows] of byRep) {
      const rep = rows[0].rep, email = rows[0].email;
      const note = email ? undefined : `${rep} has no app login email, so this list went to the office copy only.`;
      const mail = repEmail(rep, rows, note);
      const to = body.preview_to ? [body.preview_to] : email ? [email] : cc;
      const copy = body.preview_to || !email ? [] : cc;
      if (body.dry) { out.push({ rep, to, cc: copy, open: rows.length, subject: mail.subject, html: body.html ? mail.html : undefined }); continue; }
      if (!body.preview_to) {
        const { data: done } = await db.from('rep_open_proposal_emails').select('week').eq('week', week).eq('employee_id', emp).maybeSingle();
        if (done) { out.push({ rep, skipped: 'already sent this week' }); continue; }
      }
      if (!to.length || !from) { out.push({ rep, ok: false, note: 'No recipient or sender.' }); continue; }
      const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(from)}/sendMail`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ saveToSentItems: true, message: {
          subject: body.preview_to ? `[Preview] ${mail.subject} - ${rep}` : mail.subject, body: { contentType: 'HTML', content: mail.html },
          toRecipients: to.map(address => ({ emailAddress: { address } })),
          ccRecipients: copy.map(address => ({ emailAddress: { address } })),
        } }),
      });
      const result = r.ok ? { ok: true, to, cc: copy } : { ok: false, status: r.status, body: (await r.text()).slice(0, 300) };
      if (!body.preview_to) await db.from('rep_open_proposal_emails').upsert({ week, employee_id: emp, result });
      out.push({ rep, open: rows.length, ...result });
    }
    return json({ week, reps: out });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
