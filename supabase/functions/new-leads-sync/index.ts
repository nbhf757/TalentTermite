// New Leads list: finds every call, text, email and note on recent leads (Nathan 2026-12-26). READ-ONLY everywhere outside our own
// database: Podium calls + texts, the office@ mailbox (who and when only, never the words), FieldRoutes notes. Sends nothing.
// Called by pg_cron with x-sync-key = app_secrets.gps_sync; deployed with verify_jwt = false. Each source reads on from its last good
// read, with 3 hours of overlap for a lead entered after the call. Body: { days?: 1-365 } reads further back (the nightly catch-up),
// { only?: source } reads one source, { max_pages? } for a long first load of calls, { parts, part } reads one slice of the customers
// (part 0 to parts - 1), so a long first load fits in several short runs. A slice never moves the "read up to" mark.
// { only: 'podium_calls', step: true, cursor? } reads max_pages pages of a long call log and hands back `next`, the cursor to go on from.
// A source that fails is reported and logged; the others still run, and the app shows which one is behind.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { digits, emailKey, fromCall, fromMail, fromMessage, fromNote, pacificToIso, type TouchRow } from './logic.ts';
import { callbackNote, type CallbackRow } from './callback.ts';

const env = (k: string) => Deno.env.get(k) ?? '';
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const secret = async (k: string) => (await db.from('app_secrets').select('value').eq('key', k).maybeSingle()).data?.value as string | undefined;
type Raw = Record<string, any>;
type Ctx = { podium: () => Promise<Api>; max: number; step?: { cursor: string | null; at?: string } };
type Lead = { customer_id: string; phone: string | null; email: string | null };

function index(leads: Lead[], of: (l: Lead) => string | null) {
  const m = new Map<string, string[]>();
  for (const l of leads) { const k = of(l); if (k) m.set(k, [...(m.get(k) ?? []), l.customer_id]); }
  return m;
}

type Api = (path: string) => Promise<Raw>;
async function podiumApi(): Promise<Api> {
  const refresh = await secret('podium_refresh');
  const tr = await fetch('https://api.podium.com/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: env('PODIUM_CLIENT_ID'), client_secret: env('PODIUM_CLIENT_SECRET'), grant_type: 'refresh_token', refresh_token: refresh }) });
  const t = await tr.json().catch(() => null);
  if (!tr.ok || !t?.access_token) throw new Error(`Podium sign-in ${tr.status}`);
  if (t.refresh_token && t.refresh_token !== refresh) await db.from('app_secrets').upsert({ key: 'podium_refresh', value: t.refresh_token }); // refresh tokens rotate
  return async path => {
    const r = await fetch(`https://api.podium.com/v4${path}`, { headers: { Authorization: `Bearer ${t.access_token}` } });
    if (!r.ok) throw new Error(`Podium ${path.split('?')[0].replace(/[0-9a-f-]{36}|%2B1\d+/g, ':id')} ${r.status}`);
    return await r.json();
  };
}
async function pages(api: Api, path: string, since: string, max: number, keep: (x: Raw) => boolean, step?: Ctx['step']) {
  const out: Raw[] = [];
  let cursor: string | null = step?.cursor ?? null, n = 0;
  do {
    const j: Raw = await api(cursor ? `${path}?cursor=${encodeURIComponent(cursor)}` : `${path}?since=${encodeURIComponent(since)}&limit=100&order=asc`);
    out.push(...(j.data ?? []).filter(keep));
    cursor = j.metadata?.nextCursor ?? j.nextCursor ?? null;
    if (step) { step.cursor = cursor; step.at = j.data?.at(-1)?.createdAt; }
    if (++n >= max && cursor && step) break;
    if (n >= max && cursor) throw new Error(`Podium ${path} has more than ${max} pages`);
  } while (cursor);
  return out;
}
const podiumUsers = async (api: Api) => ((await api('/users?limit=100')).data ?? []).map((u: Raw) => ({ uid: u.uid, name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.name || '' }));
function matcher(leads: Lead[]) {
  const byPhone = index(leads, l => digits(l.phone)), byEmail = index(leads, l => emailKey(l.email));
  return (v: unknown) => byPhone.get(digits(v) ?? '') ?? byEmail.get(emailKey(v) ?? '') ?? [];
}

async function podiumCalls(leads: Lead[], since: string, x: Ctx): Promise<TouchRow[]> {
  const api = await x.podium(), users = await podiumUsers(api), idsFor = matcher(leads), rows: (TouchRow | null)[] = [];
  const calls = await pages(api, '/calls', since, x.max, c => idsFor(c.customerPhoneNumber).length > 0, x.step);
  for (let i = 0; i < calls.length; i += 5) await Promise.all(calls.slice(i, i + 5).map(async c => {
    const g = await api(`/calls/${c.uid}`), d = { ...c, ...(g.data ?? g) }; // the list leaves out the start time
    for (const id of idsFor(c.customerPhoneNumber)) rows.push(fromCall(id, d, users));
  }));
  return rows.filter((r): r is TouchRow => !!r);
}

async function leadConversations(api: Api, leads: Lead[]): Promise<Raw[]> {
  const phones = [...new Set(leads.map(l => digits(l.phone)).filter(Boolean))], found = new Map<string, Raw>();
  for (let i = 0; i < phones.length; i += 5) await Promise.all(phones.slice(i, i + 5).map(async p => {
    const c = await api(`/contacts/${encodeURIComponent(`+1${p}`)}`).catch(e => { if (/ 404$/.test((e as Error).message)) return null; throw e; }); // 404: never in Podium
    for (const v of (c?.data ?? c)?.conversations ?? []) found.set(v.uid, { uid: v.uid, channel: { type: 'phone', identifier: p } });
  }));
  return [...found.values()];
}
async function podiumTexts(leads: Lead[], since: string, x: Ctx): Promise<TouchRow[]> {
  const api = await x.podium(), users = await podiumUsers(api), idsFor = matcher(leads), rows: (TouchRow | null)[] = [];
  // A long look back asks for each lead's own conversations; Podium's full list is far too long to page through.
  const convs = Date.now() - Date.parse(since) > 4 * 864e5 ? await leadConversations(api, leads)
    : await pages(api, '/conversations', since, x.max, c => idsFor(c.channel?.identifier).length > 0);
  for (let i = 0; i < convs.length; i += 5) await Promise.all(convs.slice(i, i + 5).map(async c => {
    for (const m of await messages(c.uid)) for (const id of idsFor(c.channel.identifier)) rows.push(fromMessage(id, m, users, c.channel.type));
  }));
  async function messages(uid: string) {
    const out: Raw[] = []; let cursor: string | null = null, n = 0;
    do {
      const j = await api(`/conversations/${uid}/messages?${cursor ? `cursor=${encodeURIComponent(cursor)}` : `since=${encodeURIComponent(since)}&order=asc`}`);
      out.push(...(j.data ?? [])); cursor = j.metadata?.nextCursor ?? null;
    } while (cursor && ++n < 20);
    return out;
  }
  return rows.filter((r): r is TouchRow => !!r);
}

async function officeMail(leads: Lead[], since: string): Promise<TouchRow[]> {
  const byEmail = index(leads, l => emailKey(l.email));
  const r0 = await fetch(`https://login.microsoftonline.com/${env('MS_TENANT_ID')}/oauth2/v2.0/token`, { method: 'POST',
    body: new URLSearchParams({ client_id: env('MS_CLIENT_ID'), client_secret: env('MS_CLIENT_SECRET'), scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }) });
  if (!r0.ok) throw new Error(`Outlook sign-in ${r0.status}`);
  const auth = { Authorization: `Bearer ${(await r0.json()).access_token}` };
  const rows: TouchRow[] = [];
  // All folders at once (the office files mail into subfolders); drafts are skipped.
  const box = encodeURIComponent(env('MAIL_FROM')), office = env('MAIL_FROM').toLowerCase(), domain = office.slice(office.indexOf('@'));
  let url: string | null = `https://graph.microsoft.com/v1.0/users/${box}/messages?$filter=${encodeURIComponent(`receivedDateTime ge ${since}`)}&$select=id,internetMessageId,from,toRecipients,ccRecipients,receivedDateTime,isDraft&$top=500`;
  let n = 0;
  while (url) {
    const r: Response = await fetch(url, { headers: auth });
    if (!r.ok) throw new Error(`Outlook ${r.status}`);
    const j = await r.json();
    for (const m of j.value as Raw[]) {
      if (m.isDraft) continue;
      const from = emailKey(m.from?.emailAddress?.address), staff = !!from?.endsWith(domain), inbound = !staff; // a rep who copies office@ counts too
      const who = inbound ? [from] : [...(m.toRecipients ?? []), ...(m.ccRecipients ?? [])].map((x: Raw) => emailKey(x.emailAddress?.address));
      for (const id of new Set(who.flatMap(w => byEmail.get(w ?? '') ?? []))) rows.push(fromMail(id, { id: m.internetMessageId ?? m.id, at: m.receivedDateTime, inbound, who: from === office ? 'Office' : m.from?.emailAddress?.name ?? 'Office' }));
    }
    url = j['@odata.nextLink'] ?? null;
    if (++n >= 60 && url) throw new Error('Outlook has more mail than expected');
  }
  return rows;
}

async function notes(everyone: Lead[], since: string): Promise<TouchRow[]> {
  const leads = everyone.filter(l => /^\d+$/.test(l.customer_id)); // the others are known by address only
  let calls = 0, today: number | null = null;
  const call = async (path: string, q: Record<string, string>) => {
    calls++;
    const r = await fetch(`https://${env('FR_SUBDOMAIN')}.fieldroutes.com/api/${path}`, { method: 'POST',
      body: new URLSearchParams({ ...q, authenticationKey: env('FR_AUTH_KEY'), authenticationToken: env('FR_AUTH_TOKEN') }) });
    const d = await r.json().catch(() => null);
    if (d) delete d.params; // FieldRoutes echoes the key
    today = Number(d?.tokenUsage?.requestsReadToday) || today;
    if (!r.ok || !d || d.success === false) throw new Error(`FieldRoutes ${path} ${r.status}`);
    return d;
  };
  const from = new Date(Date.parse(since) - 864e5).toISOString().slice(0, 10), out: TouchRow[] = [];
  // Up to a week back, one search reads every new note and we keep our customers' (FieldRoutes allows 5,000 reads a day, Nathan
  // 2026-12-31). A longer look back would be tens of thousands of notes, so it asks for 100 customers at a time.
  const ours = new Set(leads.map(l => l.customer_id)), short = Date.now() - Date.parse(since) <= 7 * 864e5;
  try { for (let i = 0; i < (short ? Math.min(1, leads.length) : leads.length); i += 100) {
    const d = await call('note/search', { ...(short ? {} : { customerIDs: JSON.stringify(leads.slice(i, i + 100).map(l => Number(l.customer_id))) }), includeData: '1',
      dateAdded: JSON.stringify({ operator: '>=', value: from }) });
    let all: Raw[] = d.notes ?? []; const rest: unknown[] = d.noteIDsNoDataExported ?? [];
    for (let k = 0; k < rest.length; k += 1000) all.push(...((await call('note/get', { noteIDs: JSON.stringify(rest.slice(k, k + 1000)) })).notes ?? []));
    if (short) all = all.filter(x => ours.has(String(x.customerID)));
    out.push(...all.map(fromNote).filter((x): x is TouchRow => !!x && x.at >= since));
    // "Call again in January": keeps the customer off the call list until then (Nathan 2026-12-29).
    const later = all.map(x => callbackNote(x, pacificToIso(x.dateAdded) ?? pacificToIso(x.date))).filter((x): x is CallbackRow => !!x);
    if (later.length) { const { error: e } = await db.from('callback_notes').upsert([...new Map(later.map(x => [x.note_id, x])).values()]); if (e) throw new Error(e.message); }
  } } finally { if (calls) await db.from('fr_read_log').insert({ fn: 'new-leads-sync', mode: short ? 'notes' : 'notes, long look back', calls, read_today: today }); }
  return out;
}

Deno.serve(async req => {
  const key = await secret('gps_sync');
  if (!key || req.headers.get('x-sync-key') !== key) return new Response('forbidden', { status: 403 });
  const b = await req.json().catch(() => ({}));
  const days = b.days ? Math.min(365, Math.max(1, Number(b.days) || 3)) : null;
  const { data: marks } = await db.from('lead_touch_sync').select('source, ok_at');
  const sinceFor = (name: string) => {
    if (days) return new Date(Date.now() - days * 864e5).toISOString();
    const ok = marks?.find(m => m.source === name)?.ok_at;
    return new Date(ok ? Math.max(Date.parse(ok) - 3 * 36e5, Date.now() - 14 * 864e5) : Date.now() - 3 * 864e5).toISOString();
  };
  let token: Promise<Api> | null = null;
  const ctx: Ctx = { podium: () => (token ??= podiumApi()), max: Math.min(1500, Number(b.max_pages) || 150),
    ...(b.step && b.only === 'podium_calls' ? { step: { cursor: typeof b.cursor === 'string' ? b.cursor : null } } : {}) };
  const leads: Lead[] = [];
  for (let at = 0; at === leads.length; at += 1000) { // the server hands over 1,000 rows at a time
    const { data, error } = await db.rpc('new_lead_contacts').order('customer_id').order('phone').range(at, at + 999);
    if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
    leads.push(...(data as Lead[]));
  }
  const parts = Math.min(50, Math.max(1, Math.floor(Number(b.parts) || 1))), part = Math.floor(Number(b.part) || 0);
  if (part < 0 || part >= parts) return Response.json({ ok: false, error: 'part must be 0 to parts - 1' }, { status: 400 });
  const mine = leads.filter((_, i) => i % parts === part);
  const out: Record<string, unknown> = { leads: mine.length, days, ...(parts > 1 ? { part, parts } : {}) };
  let ok = true;
  await Promise.all(([['podium_calls', podiumCalls], ['podium_texts', podiumTexts], ['office_email', officeMail], ['fieldroutes', notes]] as const)
    .filter(([name]) => !b.only || b.only === name).map(async ([name, read]) => {
    const began = new Date().toISOString();
    let err: string | null = null, n = 0;
    try {
      const rows = [...new Map((await read(mine, sinceFor(name), ctx)).map(r => [`${r.id}|${r.customer_id}`, r])).values()];
      for (let i = 0; i < rows.length; i += 500) { const { error: e } = await db.from('lead_touches').upsert(rows.slice(i, i + 500)); if (e) throw new Error(e.message); }
      n = rows.length;
    } catch (e) { err = (e as Error).message.slice(0, 200); ok = false; }
    if (parts === 1 && !ctx.step) await db.from('lead_touch_sync').upsert({ source: name, tried_at: new Date().toISOString(), error: err, ...(err ? {} : { ok_at: began }) });
    out[name] = err ?? n;
  }));
  return Response.json({ ok, ...out, ...(ctx.step ? { next: ctx.step.cursor, at: ctx.step.at } : {}) });
});
