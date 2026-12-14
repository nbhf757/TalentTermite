// Job margin (job P&L) sync (Nathan 2026-12-13). READ-ONLY against FieldRoutes: only ticket/get and customer/get are called.
// Called by pg_cron via public.pnl_call(jsonb) with header x-sync-key = app_secrets.sched_sync. Deployed with verify_jwt = false.
// POST {mode:'probe', ticketID}      logs the field names of one ticket and a few of its line items, to check what FR returns
// POST {mode:'tickets', from, to}    invoices + line items for crew job appointments in gps_fr_appts between from and to
// FieldRoutes echoes the API key in every reply's `params`; it is deleted before anything is stored or logged.
import { createClient } from 'npm:@supabase/supabase-js@2';
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const s = (v: unknown) => (v == null ? '' : String(v)).trim();
const ts = (v: unknown) => { const x = s(v); return !x || x.startsWith('0000') ? null : x; };
const log = (kind: string, payload: unknown) => db.from('sched_log').insert({ kind, payload });
const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

function frCall() {
  const base = `https://${Deno.env.get('FR_SUBDOMAIN')}.fieldroutes.com/api`;
  return async (path: string, params: Record<string, string>) => {
    const r = await fetch(`${base}/${path}`, { method: 'POST', body: new URLSearchParams({ ...params, authenticationKey: Deno.env.get('FR_AUTH_KEY')!, authenticationToken: Deno.env.get('FR_AUTH_TOKEN')! }) });
    const t = await r.text(); let d: any; try { d = JSON.parse(t); } catch { throw new Error(`FR ${path} ${r.status}`); }
    if (!r.ok || d.success === false) throw new Error(`FR ${path}: ${s(d.errorMessage) || r.status}`);
    delete d.params;
    return d;
  };
}

async function probe(ticketID: string) {
  const d = await frCall()('ticket/get', { ticketIDs: JSON.stringify([Number(ticketID)]) });
  const t = (d.tickets ?? [])[0] ?? {};
  const items = t.items ?? [];
  return { ticketKeys: Object.keys(t), itemCount: Array.isArray(items) ? items.length : typeof items, itemKeys: Array.isArray(items) && items[0] ? Object.keys(items[0]) : [],
    sample: Array.isArray(items) ? items.slice(0, 6).map((i: any) => ({ productID: i.productID, description: i.description, quantity: i.quantity, amount: i.amount })) : null,
    total: t.total, subTotal: t.subTotal, serviceCharge: t.serviceCharge, serviceID: t.serviceID };
}

// Crew job appointments = completed appointments in gps_fr_appts whose type is crew work (not pest routes, inspections or WDI letters).
const CREW_WORK = /^(General Service|TMR Services|Repair|Sentricon Install|Electrician|Dehumidifier|Encapsulation Warranty|Reservice)/i;

async function tickets(from: string, to: string) {
  const call = frCall();
  const ap: any[] = [];
  for (let off = 0; ; off += 1000) {  // supabase-js returns at most 1000 rows per request
    const { data, error } = await db.from('gps_fr_appts').select('appointment_id,day,customer_id,type_name,raw').gte('day', from).lte('day', to).eq('status', 1)
      .order('appointment_id').range(off, off + 999);
    if (error) throw new Error(error.message);
    ap.push(...(data ?? [])); if ((data ?? []).length < 1000) break;
  }
  const byTicket: Record<string, any> = {};
  for (const a of ap) { const t = s(a.raw?.ticketID); if (t && t !== '0' && CREW_WORK.test(s(a.type_name))) byTicket[t] = a; }
  const ids = Object.keys(byTicket);
  const rows: any[] = [];
  for (const c of chunks(ids, 500)) {
    for (const t of (await call('ticket/get', { ticketIDs: JSON.stringify(c.map(Number)) })).tickets ?? []) {
      const a = byTicket[s(t.ticketID)] ?? {};
      const items = (Array.isArray(t.items) ? t.items : []).map((i: any) => ({ product_id: s(i.productID), description: s(i.description), quantity: Number(i.quantity ?? 0), amount: Number(i.amount ?? 0), discount: Number(i.discount ?? 0) || null,
        sf: Number(i.measurementSF ?? 0) || null, lf: Number(i.measurementLF ?? 0) || null, category: s(i.category) || null }));
      rows.push({ ticket_id: s(t.ticketID), appointment_id: s(a.appointment_id) || null, customer_id: s(t.customerID), subscription_id: s(a.raw?.subscriptionID) || null,
        service_day: a.day ?? null, total: Number(t.total ?? 0), subtotal: Number(t.subTotal ?? 0), service_charge: Number(t.serviceCharge ?? 0), balance: Number(t.balance ?? 0),
        invoice_date: ts(t.invoiceDate), items, synced_at: new Date().toISOString() });
    }
  }
  for (const c of chunks(rows, 500)) { const { error } = await db.from('pnl_tickets').upsert(c); if (error) throw new Error(error.message); }
  // Customer name/address for the job list: only customers not already in sched_customers (shared with the schedule board).
  const custIds = [...new Set(rows.map(r => r.customer_id).filter(Boolean))];
  const have = new Set<string>();
  for (const c of chunks(custIds, 500)) { const { data } = await db.from('sched_customers').select('customer_id').in('customer_id', c); for (const r of data ?? []) have.add(r.customer_id); }
  const need = custIds.filter(i => !have.has(i));
  const cs: any[] = [];
  for (const c of chunks(need, 1000)) cs.push(...((await call('customer/get', { customerIDs: JSON.stringify(c.map(Number)) })).customers ?? []));
  const crow = cs.map(c => ({ customer_id: s(c.customerID), name: (s(c.companyName) || `${s(c.fname)} ${s(c.lname)}`).trim(), address: s(c.address), city: s(c.city),
    lat: Number(c.lat) || null, lng: Number(c.lng) || null, phone: s(c.phone1), email: s(c.email), synced_at: new Date().toISOString() }));
  for (const c of chunks(crow, 500)) { const { error } = await db.from('sched_customers').upsert(c); if (error) throw new Error(error.message); }
  return { from, to, appts: ap.length, tickets: rows.length, customers_added: crow.length };
}

Deno.serve(async req => {
  const { data: sec } = await db.from('app_secrets').select('value').eq('key', 'sched_sync').maybeSingle();
  if (!sec?.value || req.headers.get('x-sync-key') !== sec.value) return new Response('forbidden', { status: 403 });
  const b = await req.json().catch(() => ({}));
  try {
    let out: unknown;
    if (b.mode === 'probe') out = await probe(s(b.ticketID));
    else if (b.mode === 'tickets') out = await tickets(b.from, b.to);
    else return new Response('unknown mode', { status: 400 });
    await log('pnl_' + b.mode, out);
    return new Response(JSON.stringify({ ok: true, out }));
  } catch (e) { await log('pnl_error', { mode: b.mode, msg: String(e).slice(0, 500) }); return new Response(JSON.stringify({ ok: false }), { status: 500 }); }
});
