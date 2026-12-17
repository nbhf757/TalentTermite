// FieldRoutes billing (invoices) by invoice date, to match FR's "Billing by Service Type" report (Nathan 2026-12-16).
// READ-ONLY against FieldRoutes: only ticket/search and ticket/get are called. Never writes to FieldRoutes.
// Called by pg_cron / SQL with header x-sync-key = app_secrets.sched_sync. Deployed with verify_jwt = false.
// POST {mode:'probe'}            field names of one recent ticket (no values) + which search filter works
// POST {mode:'sync', from, to}   every invoice dated from..to -> public.fr_invoices
// FieldRoutes echoes the API key in every reply's `params`; it is deleted and never stored.
import { createClient } from 'npm:@supabase/supabase-js@2';
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const s = (v: unknown) => (v == null ? '' : String(v)).trim();
const ts = (v: unknown) => { const x = s(v); return !x || x.startsWith('0000') ? null : x; };
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const chunks = <T,>(a: T[], k: number) => Array.from({ length: Math.ceil(a.length / k) }, (_, i) => a.slice(i * k, i * k + k));

async function call(path: string, params: Record<string, string>) {
  const base = `https://${Deno.env.get('FR_SUBDOMAIN')}.fieldroutes.com/api`;
  const r = await fetch(`${base}/${path}`, { method: 'POST', body: new URLSearchParams({ ...params, authenticationKey: Deno.env.get('FR_AUTH_KEY')!, authenticationToken: Deno.env.get('FR_AUTH_TOKEN')! }) });
  const t = await r.text(); let d: any; try { d = JSON.parse(t); } catch { throw new Error(`FR ${path} ${r.status}`); }
  if (!r.ok || d.success === false) throw new Error(`FR ${path}: ${s(d.errorMessage) || r.status}`);
  delete d.params;
  return d;
}

async function search(from: string, to: string) {
  const range = JSON.stringify({ operator: 'BETWEEN', value: [from, to] });
  const tried: Record<string, string> = {};
  for (const field of ['invoiceDate', 'date', 'dateCreated']) {
    try {
      const d = await call('ticket/search', { [field]: range, includeData: '0' });
      const ids = (d.ticketIDs ?? []).map(s).filter(Boolean);
      tried[field] = `ok ${ids.length}`;
      if (ids.length) return { field, ids, tried };
    } catch (e) { tried[field] = String(e).slice(0, 120); }
  }
  return { field: null, ids: [] as string[], tried };
}

async function probe() {
  const t = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const sr = await search(t, t);
  const d = sr.ids.length ? await call('ticket/get', { ticketIDs: JSON.stringify([Number(sr.ids[0])]) }) : { tickets: [] };
  const tk = (d.tickets ?? [])[0] ?? {};
  const items = tk.items ?? [];
  return { search: sr.tried, used: sr.field, ticketKeys: Object.keys(tk), itemKeys: Array.isArray(items) && items[0] ? Object.keys(items[0]) : [] };
}

async function sync(from: string, to: string) {
  const sr = await search(from, to);
  const rows: any[] = [];
  for (const c of chunks(sr.ids, 1000)) {
    for (const t of (await call('ticket/get', { ticketIDs: JSON.stringify(c.map(Number)) })).tickets ?? []) {
      const items = Array.isArray(t.items) ? t.items : [];
      rows.push({ ticket_id: s(t.ticketID), customer_id: s(t.customerID) || null, subscription_id: n(t.subscriptionID) > 0 ? s(t.subscriptionID) : null,
        appointment_id: n(t.appointmentID) > 0 ? s(t.appointmentID) : null, service_id: n(t.serviceID) > 0 ? s(t.serviceID) : null,
        invoice_date: ts(t.invoiceDate) ?? ts(t.date), date_created: ts(t.dateCreated), active: s(t.active) !== '0',
        total: n(t.total), subtotal: n(t.subTotal), tax: n(t.taxAmount), service_charge: n(t.serviceCharge), production_value: t.productionValue == null ? null : n(t.productionValue),
        balance: n(t.balance), items: items.map((i: any) => ({ product: s(i.productID), description: s(i.description), qty: n(i.quantity), amount: n(i.amount) })),
        synced_at: new Date().toISOString() });
    }
  }
  for (const c of chunks(rows, 500)) { const { error } = await db.from('fr_invoices').upsert(c); if (error) throw new Error(error.message); }
  return { from, to, field: sr.field, tried: sr.tried, tickets: rows.length };
}

Deno.serve(async req => {
  const { data: sec } = await db.from('app_secrets').select('value').eq('key', 'sched_sync').maybeSingle();
  if (!sec?.value || req.headers.get('x-sync-key') !== sec.value) return new Response('forbidden', { status: 403 });
  const b = await req.json().catch(() => ({}));
  try {
    let out: unknown;
    if (b.mode === 'probe') out = await probe();
    else if (b.mode === 'sync') out = await sync(s(b.from), s(b.to));
    else return new Response('unknown mode', { status: 400 });
    return new Response(JSON.stringify({ ok: true, out }));
  } catch (e) { return new Response(JSON.stringify({ ok: false, error: String(e).slice(0, 300) }), { status: 500 }); }
});
