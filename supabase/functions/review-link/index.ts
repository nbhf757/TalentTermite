// Attributable Google review link (Nathan 2026-12-15). Google review links can't carry a tag, so we hand the customer
// our own short link, count the click, and send them on to Google's "write a review" page. review_match() then credits
// the review to the crew or pest tech who asked (see migration 20261215000095).
//
//   POST { appointment_id }  (signed in: the crew lead of that job's crew, the pest tech on that stop, or the office)
//        -> { link, phone, first, sender, brand, team }   phone from FieldRoutes customer/get (READ-ONLY), may be null
//   POST { appointment_id, send: true, phone? }  -> also texts it from the company's Podium number (when Podium is set up:
//        secrets PODIUM_CLIENT_ID / PODIUM_CLIENT_SECRET, refresh token in app_secrets 'podium_refresh' or secret
//        PODIUM_REFRESH_TOKEN, location uids in sched_settings reviews.podium_location {foundation, pest})
//        -> { ..., sent: true } so the lead never gives out their own number (Nathan 2026-12-15)
//   GET  ?t=<token>          (the customer, no sign-in) -> 302 to the Google review page
//
// Deployed with verify_jwt = false: the GET is public; the POST checks the caller itself.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const FALLBACK = 'https://search.google.com/local/writereview?placeid=ChIJCx4NgaPruokRCAb0hWRdeIw';

async function frCustomer(id: string): Promise<{ phone: string | null; first: string | null }> {
  try {
    const r = await fetch(`https://${Deno.env.get('FR_SUBDOMAIN')}.fieldroutes.com/api/customer/get`, {
      method: 'POST', body: new URLSearchParams({ customerIDs: JSON.stringify([Number(id)]),
        authenticationKey: Deno.env.get('FR_AUTH_KEY')!, authenticationToken: Deno.env.get('FR_AUTH_TOKEN')! }) });
    const c = (await r.json())?.customers?.[0];
    const phone = [c?.phone1, c?.phone2].map((p: string | undefined) => (p ?? '').replace(/\D/g, '')).find((p: string) => p.length >= 10) ?? null;
    return { phone, first: c?.fname ? String(c.fname).split(/[ &]/)[0] : null };
  } catch { return { phone: null, first: null }; }
}

/** Same wording as the app's reviewText (lib/reviews.ts). */
function reviewText(first: string | null, link: string, sender: string | null, brand: string, team: string | null) {
  const me = sender ? sender : team ? `the ${team} crew` : 'your Talent team';
  return `Hi${first ? ` ${first}` : ''}, this is ${me} with ${brand}. Thanks for having us out today! `
    + `If we did a great job, would you leave us a quick Google review? It means a lot to ${team ? 'my crew' : 'me'}. ${link}`;
}

// deno-lint-ignore no-explicit-any
async function podiumToken(admin: any): Promise<string | null> {
  const id = Deno.env.get('PODIUM_CLIENT_ID'), secret = Deno.env.get('PODIUM_CLIENT_SECRET');
  if (!id || !secret) return null;
  const { data: row } = await admin.from('app_secrets').select('value').eq('key', 'podium_refresh').maybeSingle();
  const refresh = row?.value ?? Deno.env.get('PODIUM_REFRESH_TOKEN');
  if (!refresh) return null;
  const r = await fetch('https://accounts.podium.com/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: id, client_secret: secret, grant_type: 'refresh_token', refresh_token: refresh }) });
  const t = await r.json().catch(() => null);
  if (!r.ok || !t?.access_token) throw new Error(`Podium sign-in failed (${r.status}).`);
  if (t.refresh_token && t.refresh_token !== refresh) // Podium may rotate the refresh token: keep the newest
    await admin.from('app_secrets').upsert({ key: 'podium_refresh', value: t.refresh_token });
  return t.access_token as string;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: st } = await admin.from('sched_settings').select('value').eq('key', 'reviews').maybeSingle();
  const urls = (st?.value?.review_url ?? {}) as Record<string, string>;

  if (req.method === 'GET') {
    const t = new URL(req.url).searchParams.get('t') ?? '';
    let loc = 'foundation';
    if (t) {
      const { data: a } = await admin.from('review_asks').select('clicks, first_click_at, location').eq('token', t).maybeSingle();
      if (a) {
        loc = a.location;
        await admin.from('review_asks').update({ clicks: a.clicks + 1, first_click_at: a.first_click_at ?? new Date().toISOString() }).eq('token', t);
      }
    }
    return new Response(null, { status: 302, headers: { Location: urls[loc] ?? FALLBACK, 'Cache-Control': 'no-store' } });
  }

  try {
    const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: u } = await user.auth.getUser();
    if (!u?.user) return json({ error: 'Sign in first.' }, 401);
    const { appointment_id, send, phone: typed } = await req.json() as { appointment_id?: string; send?: boolean; phone?: string };
    if (!appointment_id) return json({ error: 'Which job?' }, 400);

    const { data: s } = await admin.from('sched_appts').select('appointment_id, customer_id, customer_name, tech_name, day')
      .eq('appointment_id', appointment_id).maybeSingle();
    if (!s) return json({ error: 'Job not found.' }, 404);
    const { data: c } = await admin.from('sched_crews').select('crew, kind').eq('tech_name', s.tech_name).maybeSingle();
    if (!c || !['crew', 'pest'].includes(c.kind)) return json({ error: 'Only crew and pest jobs.' }, 400);
    const kind = c.kind as 'crew' | 'pest';
    const who = kind === 'pest' ? s.tech_name : c.crew;

    // Who may ask: the office, the crew's lead, or the pest tech on the stop (or the pest lead).
    const { data: prof } = await admin.from('profiles').select('role').eq('id', u.user.id).maybeSingle();
    let ok = ['admin', 'manager', 'office'].includes(prof?.role ?? '');
    if (!ok && kind === 'crew') ok = !!(await admin.from('crew_leads').select('crew').eq('user_id', u.user.id).eq('crew', who).maybeSingle()).data;
    if (!ok && kind === 'pest') {
      const { data: t } = await admin.from('pest_techs').select('tech_name, is_lead').eq('user_id', u.user.id).maybeSingle();
      ok = !!t && (t.tech_name === who || t.is_lead);
    }
    if (!ok) return json({ error: "That's not your job." }, 403);

    let { data: ask } = await admin.from('review_asks').select('token').eq('appointment_id', appointment_id).maybeSingle();
    if (!ask) {
      const token = crypto.randomUUID().replace(/-/g, '').slice(0, 10);
      const ins = await admin.from('review_asks').insert({ token, appointment_id, kind, who, customer_id: s.customer_id,
        customer_name: s.customer_name, location: kind === 'pest' ? 'pest' : 'foundation', created_by: u.user.id }).select('token').single();
      if (ins.error) return json({ error: ins.error.message }, 500);
      ask = ins.data;
    }
    const cust = s.customer_id ? await frCustomer(String(s.customer_id)) : { phone: null, first: null };
    // The text is signed by a person (Nathan 2026-12-15: "come from Nelson, not Talent"): the pest tech on the stop, or
    // the crew's lead (the caller when they lead this crew, else the first lead on file for it).
    let sender: string | null = null;
    if (kind === 'pest') sender = String(s.tech_name).split(' ')[0];
    else {
      const { data: leads } = await admin.from('crew_leads').select('user_id').eq('crew', who);
      const ids = (leads ?? []).map(l => l.user_id as string);
      const pick = ids.includes(u.user.id) ? u.user.id : ids[0];
      if (pick) {
        const { data: lp } = await admin.from('profiles').select('full_name').eq('id', pick).maybeSingle();
        sender = lp?.full_name ? String(lp.full_name).split(' ')[0] : null;
      }
    }
    const link = `${url}/functions/v1/review-link?t=${ask!.token}`;
    const brand = kind === 'pest' ? 'Talent Pest Control' : 'Talent Foundation Solutions';
    const team = kind === 'crew' ? who : null;
    const locUid = (st?.value?.podium_location ?? {})[kind === 'pest' ? 'pest' : 'foundation'] as string | undefined;
    const podium = !!(Deno.env.get('PODIUM_CLIENT_ID') && locUid);
    const out = { link, phone: cust.phone, first: cust.first, sender, brand, team, podium };
    if (!send) return json(out);

    // Send through Podium from the company number.
    const to = (typed ?? cust.phone ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    if (to.length !== 10) return json({ ...out, error: 'No good phone number for this customer.' }, 400);
    if (!podium) return json({ ...out, error: 'Podium is not set up yet.' }, 400);
    const token = await podiumToken(admin);
    if (!token) return json({ ...out, error: 'Podium is not set up yet.' }, 400);
    const pr = await fetch('https://api.podium.com/v4/messages', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ channel: { type: 'phone', identifier: to }, locationUid: locUid,
        body: reviewText(cust.first, link, sender, brand, team), ...(cust.first ? { contactName: cust.first } : {}) }) });
    if (!pr.ok) return json({ ...out, error: `Podium didn't send it (${pr.status}): ${(await pr.text()).slice(0, 200)}` }, 502);
    await admin.from('review_asks').update({ sent_via: 'podium', sent_at: new Date().toISOString(), sent_by: u.user.id })
      .eq('token', ask!.token);
    return json({ ...out, sent: true });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
