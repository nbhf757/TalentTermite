// Emails John when a proposal is saved at 10% off or more (Nathan 2026-12-23). A trigger on public.proposals calls this with
// { id }. No login: it takes only an id, emails only the fixed list in app_settings.discount_alert, and sends once per
// proposal and percent (proposals.discount_alerted_pct), so calling it again does nothing.
// Secrets: MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, MAIL_FROM (already set for submit-proposal).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { discountEmail } from './email.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function send(to: string[], mail: { subject: string; html: string }) {
  const env = (k: string) => Deno.env.get(k) ?? '';
  const t = await fetch(`https://login.microsoftonline.com/${env('MS_TENANT_ID')}/oauth2/v2.0/token`, {
    method: 'POST', body: new URLSearchParams({ client_id: env('MS_CLIENT_ID'), client_secret: env('MS_CLIENT_SECRET'), scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  });
  if (!t.ok) throw new Error(`Microsoft sign-in failed (${t.status})`);
  const token = (await t.json()).access_token as string;
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(env('MAIL_FROM'))}/sendMail`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ saveToSentItems: true, message: { subject: mail.subject, body: { contentType: 'HTML', content: mail.html },
      toRecipients: to.map(address => ({ emailAddress: { address } })) } }),
  });
  if (!r.ok) throw new Error(`Email failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
}

Deno.serve(async req => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let id = '';
  try { id = String((await req.json()).id ?? ''); } catch { /* checked below */ }
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'id required' }, 400);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  const { data: s } = await db.from('app_settings').select('value').eq('key', 'discount_alert').maybeSingle();
  const cfg = (s?.value ?? {}) as { to?: string[]; min_pct?: number };
  const to = (cfg.to ?? []).filter(Boolean), min = Number(cfg.min_pct ?? 10);
  const { data: p } = await db.from('proposals')
    .select('id, number, status, subtotal, discount_pct, discount_amount, total, discount_approver_name, discount_alerted_pct, military:doc->choice->military, customer:customers(first_name, last_name, address, city), rep:profiles!proposals_rep_id_fkey(full_name)')
    // deno-lint-ignore no-explicit-any
    .eq('id', id).maybeSingle() as { data: any };
  if (!p) return json({ error: 'Not found' }, 404);
  const pct = Number(p.discount_pct), prev = p.discount_alerted_pct;
  if (!to.length || pct < min || (prev != null && Number(prev) === pct)) return json({ ok: true, skipped: true });

  // Claim it first so two calls never send two emails; put it back if the email fails.
  const claim = db.from('proposals').update({ discount_alerted_pct: pct }).eq('id', id);
  const { data: mine } = await (prev == null ? claim.is('discount_alerted_pct', null) : claim.eq('discount_alerted_pct', prev)).select('id');
  if (!mine?.length) return json({ ok: true, skipped: true });
  let ok = true, note = 'accepted';
  try {
    await send(to, discountEmail({ number: p.number, signed: p.status === 'signed', pct, amount: Number(p.discount_amount), subtotal: Number(p.subtotal), total: Number(p.total),
      military: p.military === true, approver: p.discount_approver_name, rep: p.rep?.full_name ?? 'A rep',
      customer: `${p.customer?.first_name ?? ''} ${p.customer?.last_name ?? ''}`.trim(), address: [p.customer?.address, p.customer?.city].filter(Boolean).join(', ') }));
  } catch (e) {
    ok = false; note = (e as Error).message;
    await db.from('proposals').update({ discount_alerted_pct: prev }).eq('id', id);
  }
  await db.from('fr_sync_log').insert({ proposal_id: id, action: 'email_discount_alert', response: { body: note }, ok });
  return json({ ok, note }, ok ? 200 : 502);
});
