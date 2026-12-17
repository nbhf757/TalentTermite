// Dehumidifier install email (Nathan 2026-12-16). Weekdays 10:15 AM ET (pg_cron dehu-install-email -> dehu_email_fire()).
// Reads view dehu_install_ready (built from FieldRoutes data the app already syncs; nothing is written to FieldRoutes),
// and for each customer whose whole job is done emails the AprilAire owner's manual + warranty steps + our programs
// from office@ (Microsoft Graph, same sender as proposals), signed by Lindsey. Every outcome goes in dehu_install_emails.
//
// sched_settings 'dehu_email': { live, start_date, max_age_days, repeat_days, test_to[], bcc[], manual_ref }
//   live=false -> log-only ('would_send'); nobody is emailed. Flip to true at Nathan's go-live.
// Body (optional):
//   {}                                         the daily run
//   { test: true, customer_id?, to? }          one [TEST] email to settings.test_to (or `to`, @talenttermite.com only),
//                                              using that customer's name/date if given; never to the customer
//   { preview: true, customer_id? }            returns the HTML, sends nothing
// Auth: header x-sync-key = app_secrets.dehu_email. Deployed with verify_jwt = false.
// Secrets: MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, MAIL_FROM (office@talenttermite.com), GITHUB_TOKEN (first-use copy).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { dehuEmail } from './email.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
const BUCKET = 'customer-docs';
const MANUAL = { path: 'aprilaire-dehumidifier-owners-manual.pdf', repo: 'docs/dehu/AprilAire_Dehumidifier_Owners_Manual.pdf', type: 'application/pdf',
  name: 'AprilAire Dehumidifier Owners Manual.pdf' };
const LOGO = { path: 'talent-logo.png', repo: 'app/public/icon-192.png', type: 'image/png' };
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

type Settings = { live?: boolean; start_date?: string; max_age_days?: number; repeat_days?: number; test_to?: string[]; bcc?: string[]; manual_ref?: string };
type Ready = { customer_id: string; customer_name: string | null; email: string | null; install_day: string; job_done_day: string | null;
  pending_job_appts: number; signals: string[] };

const todayET = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** Copies a repo file into the public bucket the first time; returns its public URL (and bytes when asked). */
async function asset(a: { path: string; repo: string; type: string }, ref: string, wantBytes: boolean) {
  const url = db.storage.from(BUCKET).getPublicUrl(a.path).data.publicUrl;
  if (wantBytes) {
    const have = await db.storage.from(BUCKET).download(a.path);
    if (have.data) return { url, bytes: new Uint8Array(await have.data.arrayBuffer()) };
  } else {
    const { data } = await db.storage.from(BUCKET).list('', { search: a.path });
    if (data?.some(f => f.name === a.path)) return { url, bytes: null };
  }
  const token = Deno.env.get('GITHUB_TOKEN');
  if (!token) throw new Error(`${a.path} is not in storage yet and GITHUB_TOKEN is not set`);
  const r = await fetch(`https://api.github.com/repos/${Deno.env.get('GITHUB_REPO') || 'nbhf757/talenttermite'}/contents/${a.repo}?ref=${encodeURIComponent(ref)}`,
    { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.raw', 'User-Agent': 'talent-app' } });
  if (!r.ok) throw new Error(`GitHub ${a.repo}@${ref}: ${r.status}`);
  const bytes = new Uint8Array(await r.arrayBuffer());
  const up = await db.storage.from(BUCKET).upload(a.path, bytes, { contentType: a.type, upsert: true });
  if (up.error) throw new Error(`storage upload ${a.path}: ${up.error.message}`);
  return { url, bytes };
}

async function msToken() {
  const tenant = Deno.env.get('MS_TENANT_ID'), id = Deno.env.get('MS_CLIENT_ID'), secret = Deno.env.get('MS_CLIENT_SECRET');
  if (!tenant || !id || !secret) throw new Error('Email is not set up (MS_* secrets)');
  const r = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: secret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`Microsoft sign-in failed (${r.status})`);
  return d.access_token as string;
}

/** Draft -> attach the manual with an upload session (it is ~9.6 MB, over Graph's 3 MB inline limit) -> send.
 *  If the attachment fails the email still goes: its body has a download link. */
async function send(to: string[], bcc: string[], mail: { subject: string; html: string }, manual: Uint8Array) {
  const from = Deno.env.get('MAIL_FROM');
  if (!from) throw new Error('MAIL_FROM not set');
  const token = await msToken();
  const base = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(from)}`;
  const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const d = await fetch(`${base}/messages`, { method: 'POST', headers: auth, body: JSON.stringify({
    subject: mail.subject, body: { contentType: 'HTML', content: mail.html },
    toRecipients: to.map(address => ({ emailAddress: { address } })),
    bccRecipients: bcc.map(address => ({ emailAddress: { address } })),
  }) });
  if (!d.ok) throw new Error(`Graph draft ${d.status}: ${(await d.text()).slice(0, 200)}`);
  const msg = await d.json();
  let attached = false, attachNote = '';
  try {
    const s = await fetch(`${base}/messages/${msg.id}/attachments/createUploadSession`, { method: 'POST', headers: auth,
      body: JSON.stringify({ AttachmentItem: { attachmentType: 'file', name: MANUAL.name, size: manual.length, contentType: MANUAL.type } }) });
    if (!s.ok) throw new Error(`upload session ${s.status}: ${(await s.text()).slice(0, 200)}`);
    const { uploadUrl } = await s.json();
    const CHUNK = 327_680 * 10; // multiple of 320 KiB, under 4 MB
    for (let i = 0; i < manual.length; i += CHUNK) {
      const part = manual.subarray(i, Math.min(i + CHUNK, manual.length));
      const p = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(part.length),
        'Content-Range': `bytes ${i}-${i + part.length - 1}/${manual.length}` }, body: part });
      if (!p.ok) throw new Error(`upload chunk ${p.status}`);
    }
    attached = true;
  } catch (e) { attachNote = (e as Error).message; }
  const sd = await fetch(`${base}/messages/${msg.id}/send`, { method: 'POST', headers: auth, body: '{}' });
  if (!sd.ok) throw new Error(`Graph send ${sd.status}: ${(await sd.text()).slice(0, 200)}`);
  return { id: msg.id as string, attached, attachNote };
}

const log = (row: Record<string, unknown>) => db.from('dehu_install_emails').insert(row);

Deno.serve(async req => {
  const { data: sec } = await db.from('app_secrets').select('value').eq('key', 'dehu_email').maybeSingle();
  if (!sec?.value || req.headers.get('x-sync-key') !== sec.value) return new Response('forbidden', { status: 403 });
  const body = await req.json().catch(() => ({})) as { test?: boolean; preview?: boolean; customer_id?: string; to?: string[] };
  const { data: st } = await db.from('sched_settings').select('value').eq('key', 'dehu_email').maybeSingle();
  const cfg = (st?.value ?? {}) as Settings;
  const ref = cfg.manual_ref || 'dev';

  try {
    const logo = await asset(LOGO, ref, false).catch(() => null);
    const pick = async (id?: string) => id
      ? ((await db.from('dehu_install_ready').select('*').eq('customer_id', id).maybeSingle()).data as Ready | null) : null;

    if (body.preview) {
      const r = await pick(body.customer_id);
      const manualUrl = db.storage.from(BUCKET).getPublicUrl(MANUAL.path).data.publicUrl;
      const m = dehuEmail({ name: r?.customer_name ?? 'Jordan & Hannah Tyrrell', installDay: r?.install_day ?? todayET(), manualUrl, logoUrl: logo?.url });
      return new Response(m.html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }

    // The manual is only fetched when an email really goes out, so the log-only runs before go-live never need it.
    let manualCache: { url: string; bytes: Uint8Array | null } | null = null;
    const getManual = async () => (manualCache ??= await asset(MANUAL, ref, true));

    if (body.test) {
      const manual = await getManual();
      // Internal addresses only, so a test can never reach a customer.
      const to = (body.to?.length ? body.to : cfg.test_to ?? []).filter(a => /@talenttermite\.com$/i.test(a));
      if (!to.length) return json({ error: 'no internal test address' }, 400);
      const r = await pick(body.customer_id);
      const mail = dehuEmail({ name: r?.customer_name ?? 'Jordan & Hannah Tyrrell', installDay: r?.install_day ?? todayET(), manualUrl: manual.url, logoUrl: logo?.url, test: true });
      const out = await send(to, [], mail, manual.bytes!);
      await log({ customer_id: r?.customer_id ?? 'test', install_day: r?.install_day ?? todayET(), job_done_day: r?.job_done_day, signals: r?.signals ?? [],
        to_email: to.join(', '), status: 'test', note: out.attached ? 'manual attached' : `manual NOT attached: ${out.attachNote}`, graph_message_id: out.id });
      return json({ ok: true, to, attached: out.attached, note: out.attachNote || undefined });
    }

    // Daily run.
    const today = todayET();
    const { data: rows, error } = await db.from('dehu_install_ready').select('*').eq('pending_job_appts', 0);
    if (error) throw new Error(error.message);
    const repeatFrom = new Date(Date.now() - (cfg.repeat_days ?? 180) * 864e5).toISOString();
    const results: Record<string, unknown>[] = [];
    for (const r of (rows ?? []) as Ready[]) {
      const done = r.job_done_day ?? r.install_day;
      if (cfg.start_date && done < cfg.start_date) continue;             // never back-mail installs from before go-live
      if (done < addDays(today, -(cfg.max_age_days ?? 30))) continue;
      if (done >= today) continue;                                        // wait a day: tickets and late visits sync overnight
      const { data: prior } = await db.from('dehu_install_emails').select('status, install_day, created_at').eq('customer_id', r.customer_id)
        .gte('created_at', repeatFrom);
      const statuses = cfg.live ? ['sent', 'no_email'] : ['would_send', 'no_email'];
      if ((prior ?? []).some(p => statuses.includes(p.status))) continue;
      const to = (r.email ?? '').split(/[,;\s]+/).map(s => s.trim()).filter(s => EMAIL_RE.test(s));
      const base = { customer_id: r.customer_id, install_day: r.install_day, job_done_day: r.job_done_day, signals: r.signals, to_email: to.join(', ') || null };
      if (!to.length) { await log({ ...base, status: 'no_email', note: 'No customer email in FieldRoutes' }); results.push({ ...base, status: 'no_email' }); continue; }
      if (!cfg.live) { await log({ ...base, status: 'would_send', note: 'live is off' }); results.push({ ...base, status: 'would_send' }); continue; }
      try {
        const manual = await getManual();
        const mail = dehuEmail({ name: r.customer_name, installDay: r.install_day, manualUrl: manual.url, logoUrl: logo?.url });
        const out = await send(to, (cfg.bcc ?? []).filter(a => EMAIL_RE.test(a)), mail, manual.bytes!);
        await log({ ...base, status: 'sent', graph_message_id: out.id, note: out.attached ? null : `manual NOT attached: ${out.attachNote}` });
        results.push({ ...base, status: 'sent' });
      } catch (e) {
        await log({ ...base, status: 'failed', note: (e as Error).message.slice(0, 400) });
        results.push({ ...base, status: 'failed' });
      }
    }
    return json({ ok: true, live: !!cfg.live, count: results.length, results: results.map(x => ({ customer_id: x.customer_id, status: x.status })) });
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 500);
  }
});
