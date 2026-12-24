// Follow-up drafts for open proposals (Nathan 2026-12-24).
// { action: 'run' }   pg_cron with x-sync-key = app_secrets.gps_sync. Writes drafts, never sends. { dry: true, numbers?: [26] }
//                     returns the drafts and saves nothing.
// { action: 'send', id, subject, body, to } and { action: 'skip', id }   a signed-in rep (own) or office, manager, admin (any).
// verify_jwt off: each path checks its own caller. Off until app_settings.proposal_followups.on is true.
import Anthropic from 'npm:@anthropic-ai/sdk@1.6.0';
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { draftAll, sendOne, skipOne, type Ai, type Draft, type Mail, type RepliesFrom, type RunOpts, type SendReq, type SendStore, type Store } from './core.ts';
import { readSettings, sameJob, SCHEMA, SYSTEM, type Prop, type Touch } from './logic.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const MODEL = 'claude-opus-5-6';

async function msToken() {
  const tenant = Deno.env.get('MS_TENANT_ID'), id = Deno.env.get('MS_CLIENT_ID'), secret = Deno.env.get('MS_CLIENT_SECRET');
  if (!tenant || !id || !secret) throw new Error('Email is not set up.');
  const r = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: secret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  });
  if (!r.ok) throw new Error(`Microsoft sign-in failed (${r.status})`);
  return (await r.json()).access_token as string;
}
const office = () => Deno.env.get('MAIL_FROM') ?? '';
const mailbox = (path: string) => `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(office())}${path}`;

let token: Promise<string> | null = null;
const auth = () => (token ??= msToken());

const replies: RepliesFrom = async (email, since) => {
  const f = `receivedDateTime ge ${new Date(since).toISOString()} and from/emailAddress/address eq '${email.replace(/'/g, "''")}'`;
  const r = await fetch(mailbox(`/messages?$filter=${encodeURIComponent(f)}&$top=25&$select=subject,receivedDateTime,isDraft`), { headers: { Authorization: `Bearer ${await auth()}` } });
  if (!r.ok) throw new Error(`office@ search failed (${r.status})`);
  const d = await r.json() as { value?: { subject: string | null; receivedDateTime: string; isDraft: boolean }[] };
  return (d.value ?? []).filter(m => !m.isDraft).map(m => ({ at: m.receivedDateTime, subject: m.subject ?? '' }));
};

async function mail(m: Mail): Promise<'sent' | 'refused' | 'unsure'> {
  const t = await auth(); // before the send, so a failed sign-in is a plain "did not go out"
  let r: Response;
  try {
    r = await fetch(mailbox('/sendMail'), { method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ saveToSentItems: true, message: { subject: m.subject, body: { contentType: 'HTML', content: m.html },
        toRecipients: [{ emailAddress: { address: m.to } }], replyTo: m.replyTo.map(address => ({ emailAddress: { address } })) } }) });
  } catch (e) { console.error('sendMail', (e as Error).message); return 'unsure'; }
  if (r.ok) return 'sent';
  console.error('sendMail', r.status, (await r.text().catch(() => '')).slice(0, 300));
  return r.status >= 500 ? 'unsure' : 'refused';
}

function aiWriter(): Ai {
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) throw new Error('The AI key is not set.');
  const client = new Anthropic({ apiKey });
  return async (prompt, fix) => {
    // deno-lint-ignore no-explicit-any
    const res: any = await client.beta.messages.create({
      model: MODEL, max_tokens: 16000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', system: SYSTEM,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: fix ? `${prompt}\n\nYour last draft was thrown out because it ${fix}. Write a new one that follows every rule.` : prompt }],
    // deno-lint-ignore no-explicit-any
    } as any);
    if (res.stop_reason !== 'end_turn') throw new Error(`the AI stopped early (${res.stop_reason})`);
    // deno-lint-ignore no-explicit-any
    const text = (res.content as any[]).filter(b => b.type === 'text').map(b => b.text).join('');
    return { draft: JSON.parse(text) as Draft, model: res.model, usage: res.usage };
  };
}

// deno-lint-ignore no-explicit-any
type Db = any;
const COLS = 'id, number, status, total, brand, discount_pct, sent_at, sign_emailed_at, last_resent_at, view_seconds, last_viewed_at, follow_up_on, follow_up_note, follow_up_set_at, followups_off, customer_replied_at, followups_since, sign_token_hash, sign_expires_at, customer_id, rep_id, doc, customer:customers(first_name, last_name, company, email, address), rep:profiles!proposals_rep_id_fkey(full_name, email)';
// deno-lint-ignore no-explicit-any
const toProp = ({ customer: c, rep, ...r }: any): Prop => ({ ...r, total: Number(r.total), discount_pct: Number(r.discount_pct ?? 0), view_seconds: r.view_seconds ?? 0,
  first_name: c?.first_name ?? '', last_name: c?.last_name ?? '', company: c?.company ?? '', email: (c?.email ?? '').trim(), address: c?.address ?? '',
  rep: rep?.full_name ?? '', rep_email: rep?.email ?? '' });

function stores(db: Db): Store & SendStore {
  const f = () => db.from('proposal_followups'), now = () => new Date().toISOString();
  return {
    settings: async () => readSettings((await db.from('app_settings').select('value').eq('key', 'proposal_followups').maybeSingle().throwOnError()).data?.value),
    openProposals: async () => (await db.from('proposals').select(COLS).in('status', ['sent', 'viewed']).limit(500).throwOnError()).data.map(toProp),
    signedJobs: async () => new Set((await db.from('proposals').select('customer:customers(email, address)').eq('status', 'signed').limit(2000).throwOnError()).data
      // deno-lint-ignore no-explicit-any
      .filter((r: any) => r.customer?.email && r.customer?.address).map((r: any) => sameJob(r.customer))),
    touches: async () => (await f().select('id, proposal_id, status, kind, drafted_at, acted_at, proposal:proposals!inner(status)').in('proposal.status', ['sent', 'viewed']).limit(5000).throwOnError()).data as (Touch & { id: string })[],
    addDraft: async d => { await f().insert(d).throwOnError(); },
    closeDraft: async (id, status, why) => { await f().update({ status, stop_why: why, acted_at: now() }).eq('id', id).eq('status', 'ready').throwOnError(); },
    settle: async id => { await f().update({ status: 'unsure' }).eq('id', id).eq('status', 'sending').throwOnError(); },
    markReplied: async (id, at) => { await db.from('proposals').update({ customer_replied_at: at }).eq('id', id).throwOnError(); },
    get: async id => {
      if (!/^[0-9a-f-]{36}$/i.test(id ?? '')) return null;
      const { data } = await f().select(`id, proposal_id, status, kind, subject, body, drafted_at, proposal:proposals(${COLS})`).eq('id', id).maybeSingle().throwOnError();
      if (!data) return null;
      const { proposal, ...row } = data;
      return { f: row, p: toProp(proposal) };
    },
    claim: async (id, me) => !!(await f().update({ status: 'sending', acted_by: me, acted_at: now() }).eq('id', id).eq('status', 'ready').select('id').throwOnError()).data?.length,
    release: async id => { await f().update({ status: 'ready', acted_by: null, acted_at: null }).eq('id', id).eq('status', 'sending').throwOnError(); },
    finish: async (id, status, x) => { await f().update({ status, subject: x.subject, body: x.body, sent_to: x.to, acted_at: now() }).eq('id', id).throwOnError(); },
    setLink: async (p, hash, expires, to) => !!(await db.from('proposals').update({ sign_token_hash: hash, sign_expires_at: expires, sign_email_to: to })
      .eq('id', p.id).in('status', ['sent', 'viewed']).eq('followups_off', false).select('id').throwOnError()).data?.length,
    restoreLink: async (p, hash) => { await db.from('proposals').update({ sign_token_hash: p.sign_token_hash, sign_expires_at: p.sign_expires_at }).eq('id', p.id).eq('sign_token_hash', hash).throwOnError(); },
    afterSend: async (p, to) => {
      // The rep's date is done once it is due; a date set for later while this was open is left alone.
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
      await db.from('proposals').update({ follow_up_on: null, follow_up_note: null, follow_up_set_by: null, follow_up_set_at: null }).eq('id', p.id).lte('follow_up_on', today);
      if (!p.sign_emailed_at) await db.from('proposals').update({ sign_emailed_at: now() }).eq('id', p.id);
      if (to.toLowerCase() !== p.email.toLowerCase()) await db.from('customers').update({ email: to, updated_at: now() }).eq('id', p.customer_id);
    },
    skip: async (id, me) => {
      const { data } = await f().update({ status: 'skipped', acted_by: me, acted_at: now() }).eq('id', id).eq('status', 'ready').select('proposal_id, kind').throwOnError();
      if (!data?.length) return false;
      // Skipping a dated one clears the date, or it would come straight back tomorrow.
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
      if (data[0].kind === 'date') await db.from('proposals').update({ follow_up_on: null, follow_up_note: null, follow_up_set_by: null, follow_up_set_at: null }).eq('id', data[0].proposal_id).lte('follow_up_on', today);
      return true;
    },
  };
}

async function newLink() {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const t = btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
  const app = (Deno.env.get('APP_URL') || 'https://talenttermite.netlify.app').replace(/\/+$/, '');
  return { url: `${app}/?sign=${t}`, hash: [...h].map(b => b.toString(16).padStart(2, '0')).join('') };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const b = await req.json().catch(() => ({})) as { action?: string } & RunOpts & SendReq;
  token = null;
  try {
    if (b.action === 'run') {
      const { data: sec } = await db.from('app_secrets').select('value').eq('key', 'gps_sync').maybeSingle();
      if (!sec?.value || req.headers.get('x-sync-key') !== sec.value) return new Response('forbidden', { status: 403 });
      const out = await draftAll(stores(db), replies, aiWriter(), new Date(), { dry: b.dry === true, numbers: b.numbers });
      console.log(JSON.stringify({ event: 'followups', ...out, drafts: undefined }));
      return json(out);
    }
    const { data: u } = await db.auth.getUser((req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, ''));
    if (!u?.user) return json({ error: 'Sign in again.' }, 401);
    const { data: me } = await db.from('profiles').select('id, role, active').eq('id', u.user.id).maybeSingle();
    if (!me?.active) return json({ error: 'Your login is not set up as a Talent user yet. Ask Nathan or John.' }, 403);
    const store = stores(db);
    if (b.action === 'skip') { const r = await skipOne(store, me, b.id); return json(r.body, r.status); }
    if (b.action === 'send') {
      const r = await sendOne({ store, replies, mail, newLink, office: office(), now: new Date() }, me, { id: String(b.id ?? ''), subject: String(b.subject ?? ''), body: String(b.body ?? ''), to: String(b.to ?? '') });
      return json(r.body, r.status);
    }
    return json({ error: 'Unknown action.' }, 400);
  } catch (e) {
    console.error('proposal-followups', (e as Error).message);
    return json({ error: 'Something went wrong. Refresh the list before you try again.' }, 500);
  }
});
