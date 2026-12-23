// Emails the person who left app feedback (Nathan 2026-12-16): "we got it" right away, then when it is being worked on,
// shipped, or not done, with the triage's rep-facing response. From Nathan's mailbox (FEEDBACK_FROM, default
// nathan@talenttermite.com); if Microsoft refuses that mailbox it falls back to MAIL_FROM with replies going to Nathan.
// Runs every 5 minutes from pg_cron (header x-sync-key = app_secrets 'feedback_reply'). verify_jwt off.
// Secrets: MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, MAIL_FROM (already set), optional FEEDBACK_FROM, APP_URL.
// Nathan is CC'd on every email (Nathan 2026-12-23: "CC me on those emails"); FEEDBACK_CC overrides (comma list).
// Records feedback.notified_status / notified_at / notify_note so nothing is sent twice. Never emails Nathan his own notes.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { feedbackEmail, shouldSend } from './email.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const SKIP = new Set(['nathan@talenttermite.com']);

async function graphToken() {
  const tenant = Deno.env.get('MS_TENANT_ID'), id = Deno.env.get('MS_CLIENT_ID'), secret = Deno.env.get('MS_CLIENT_SECRET');
  if (!tenant || !id || !secret) throw new Error('Microsoft app secrets are not set.');
  const r = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: secret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  });
  if (!r.ok) throw new Error(`Microsoft sign-in ${r.status}`);
  return (await r.json()).access_token as string;
}

async function send(token: string, from: string, to: string, subject: string, html: string, replyTo?: string, cc: string[] = []) {
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(from)}/sendMail`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { subject, body: { contentType: 'HTML', content: html }, toRecipients: [{ emailAddress: { address: to } }],
      ...(cc.length ? { ccRecipients: cc.map(address => ({ emailAddress: { address } })) } : {}),
      ...(replyTo ? { replyTo: [{ emailAddress: { address: replyTo } }] } : {}) }, saveToSentItems: true }),
  });
  return { ok: r.ok, status: r.status, text: r.ok ? '' : (await r.text()).slice(0, 200) };
}

Deno.serve(async req => {
  const url = Deno.env.get('SUPABASE_URL')!;
  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: key } = await db.from('app_secrets').select('value').eq('key', 'feedback_reply').maybeSingle();
  if (!key?.value || req.headers.get('x-sync-key') !== key.value) return json({ error: 'not allowed' }, 401);
  const body = await req.json().catch(() => ({})) as { dry_run?: boolean; id?: string };

  let q = db.from('feedback').select('id, created_at, user_id, user_name, message, screen, status, response, notified_status')
    .gte('created_at', new Date(Date.now() - 45 * 86400000).toISOString()).order('created_at').limit(200);
  if (body.id) q = q.eq('id', body.id);
  const { data: rows, error } = await q;
  if (error) return json({ error: error.message }, 500);
  const due = (rows ?? []).map(r => ({ r, stage: shouldSend(r) })).filter(x => x.stage).slice(0, 20);
  if (!due.length) return json({ sent: 0 });

  const ids = [...new Set(due.map(x => x.r.user_id).filter(Boolean))];
  const { data: people } = await db.from('profiles').select('id, email, full_name').in('id', ids);
  const byId = new Map((people ?? []).map(p => [p.id as string, p]));
  const appUrl = (Deno.env.get('APP_URL') || 'https://talenttermite.netlify.app').replace(/\/+$/, '');
  const nathan = Deno.env.get('FEEDBACK_FROM') || 'nathan@talenttermite.com';
  const fallback = Deno.env.get('MAIL_FROM');
  const ccList = (Deno.env.get('FEEDBACK_CC') || 'nathan@talenttermite.com').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
  const token = body.dry_run ? '' : await graphToken();
  const out: unknown[] = [];
  for (const { r, stage } of due) {
    const p = byId.get(r.user_id);
    const to = (p?.email as string | undefined)?.toLowerCase();
    const mark = (note: string) => db.from('feedback').update({ notified_status: stage, notified_at: new Date().toISOString(), notify_note: note }).eq('id', r.id);
    if (!to || SKIP.has(to)) { await mark(to ? 'skipped: Nathan' : 'skipped: no email'); out.push({ id: r.id, skipped: true }); continue; }
    const first = String(p?.full_name ?? r.user_name ?? '').split(' ')[0];
    const mail = feedbackEmail({ stage: stage!, firstName: first, message: r.message ?? '', response: r.response, screen: r.screen, logoUrl: `${appUrl}/icon-192.png`, appUrl });
    if (body.dry_run) { out.push({ id: r.id, to, stage, subject: mail.subject }); continue; }
    const ccFor = (from: string) => ccList.filter(a => a !== to && a !== from.toLowerCase());
    let res = await send(token, nathan, to, mail.subject, mail.html, undefined, ccFor(nathan));
    let via = nathan;
    if (!res.ok && fallback && fallback !== nathan) { res = await send(token, fallback, to, mail.subject, mail.html, nathan, ccFor(fallback)); via = fallback; }
    if (res.ok) await mark(`sent ${stage} to ${to} from ${via}${ccFor(via).length ? ` cc ${ccFor(via).join(', ')}` : ''}`);
    else console.error('feedback-reply send', r.id, res.status, res.text);
    out.push({ id: r.id, to, stage, ok: res.ok, via, status: res.status });
  }
  return json({ sent: out.filter(o => (o as { ok?: boolean }).ok).length, results: out });
});
