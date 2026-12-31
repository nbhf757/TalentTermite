// Sales rep scorecard sync (Nathan 2026-12-13). READ-ONLY against FieldRoutes: only search/get calls, nothing is written to FieldRoutes.
// Called only by pg_cron / sales_call() with header x-sync-key = app_secrets.sales_sync. Deployed with verify_jwt = false.
// POST {mode:'range', from, to}  sales appointments (31/75/57/1481 + annual inspections + WDI types) in the range + subscriptions added in the range + employee names + customer names.
// POST {mode:'flags', limit?}  agent tags (customer flags) of WDI customers for the WDIs tab's real estate growth (Nathan 2026-12-14).
// POST {mode:'leads', from, to}  customers ADDED in the range with their FR customer source + all their subscriptions, for Leads by source (Nathan 2026-12-15).
// FieldRoutes echoes the API key in every reply's `params`; it is deleted on receipt and never stored or logged.
import { createClient } from 'npm:@supabase/supabase-js@2';
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const s = (v: unknown) => (v == null ? '' : String(v)).trim();
const ts = (v: unknown) => { const x = s(v); return !x || x.startsWith('0000') ? null : x; };
// 31 Service Inspection, 75 Foundation Inspection, 57 Second Opinion, 1481 Proposal Sit Down, plus WDI (TMR) inspections
// (every TMR type except 14 TMR Services, which is a follow-up treatment) so WDI inspectors' rows count their inspections.
// 1499 TMR- Jared Special added Dec 17 2026.
const WDI_TYPES = ['4', '5', '21', '34', '35', '49', '62', '1496', '1498', '1499'];
// Annual Inspection (1012) and Annual Inspection- Sentricon (1497): reps sell at these, so they count as sales appointments (Nathan 2026-12-28).
const ANNUAL_TYPES = ['1012', '1497'];
const SALES_TYPES = new Set(['31', '75', '57', '1481', ...ANNUAL_TYPES, ...WDI_TYPES]);
const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

// Every run writes its FieldRoutes request count and FieldRoutes' own running total for the day to fr_read_log (limit 5,000 a day, Nathan 2026-12-31).
// Runs that overlap share one counter, so the total is exact and the split by mode is close.
const reads = { calls: 0, today: null as number | null };
const logReads = async (mode: string) => { const calls = reads.calls; reads.calls = 0; if (calls) await db.from('fr_read_log').insert({ fn: 'sales-sync', mode, calls, read_today: reads.today }); };

function frCall() {
  const base = `https://${Deno.env.get('FR_SUBDOMAIN')}.fieldroutes.com/api`;
  return async (path: string, params: Record<string, string>) => {
    reads.calls++;
    const r = await fetch(`${base}/${path}`, { method: 'POST', body: new URLSearchParams({ ...params, authenticationKey: Deno.env.get('FR_AUTH_KEY')!, authenticationToken: Deno.env.get('FR_AUTH_TOKEN')! }) });
    const t = await r.text(); let d: any; try { d = JSON.parse(t); } catch { throw new Error(`FR ${path} ${r.status}`); }
    reads.today = Number(d.tokenUsage?.requestsReadToday) || reads.today;
    delete d.params;
    if (!r.ok || d.success === false) throw new Error(`FR ${path}: ${s(d.errorMessage) || r.status}`);
    return d;
  };
}
type Call = ReturnType<typeof frCall>;
async function getMany(call: Call, path: string, idParam: string, prop: string, ids: string[]) {
  const out: any[] = [];
  for (const c of chunks(ids, 1000)) out.push(...((await call(path, { [idParam]: JSON.stringify(c.map(Number)) }))[prop] ?? []));
  return out;
}
// Search and read the records in one request. FieldRoutes sends up to 1,000 with the search; the rest are read by ID.
async function searchAll(call: Call, path: string, params: Record<string, string>, id: string, prop: string) {
  const d = await call(`${path}/search`, { ...params, includeData: '1' });
  const rest = (d[`${id}IDsNoDataExported`] ?? []).map(String);
  return [...(d[prop] ?? []), ...(rest.length ? await getMany(call, `${path}/get`, `${id}IDs`, prop, rest) : [])] as any[];
}

async function upsert(table: string, rows: any[]) {
  for (const c of chunks(rows, 500)) { const { error } = await db.from(table).upsert(c); if (error) throw new Error(`${table}: ${error.message}`); }
}

// Customer flag assignments. FieldRoutes returns at most 1,000 rows per search and drops the rest without an error, so one customer with
// a select-all slip (#268256, 1,450 flags) hid everyone else's agent tags Dec 17-23 2026. A full reply is split until it fits. A customer
// who fills a whole reply alone gets no flags, so their WDI shows as untagged until the office cleans it up.
const FR_CAP = 1000;
type Link = { customer_id: string; flag_id: string };
async function readFlags(call: Call, ids: string[]): Promise<{ links: Link[]; overflagged: string[] }> {
  const links: Link[] = []; const overflagged: string[] = [];
  const read = async (c: string[]): Promise<void> => {
    const rows = (await call('genericFlagAssignment/search', { entityIDs: JSON.stringify(c.map(Number)), includeData: '1' })).genericFlagAssignments ?? [];
    if (rows.length >= FR_CAP) {
      if (c.length === 1) { overflagged.push(c[0]); return; }
      const mid = Math.ceil(c.length / 2);
      await read(c.slice(0, mid)); await read(c.slice(mid)); return;
    }
    for (const a of rows) if (s(a.type) === 'CUST') links.push({ customer_id: s(a.entityID), flag_id: s(a.genericFlagID) });
  };
  for (const c of chunks(ids, 300)) await read(c);
  return { links, overflagged };
}

async function range(from: string, to: string) {
  const call = frCall();
  const date = JSON.stringify({ operator: 'BETWEEN', value: [from, to] });
  // 1. Appointments (completed + pending) in the window, keep the sales types.
  const scanned = await searchAll(call, 'appointment', { date, status: JSON.stringify({ operator: 'IN', value: [0, 1] }) }, 'appointment', 'appointments');
  const appts = scanned.filter(a => SALES_TYPES.has(s(a.type)));
  // 2. Route -> rep (the rep's own Flex Route; appointment.employeeID is whoever booked it).
  const routes: Record<string, string> = {};
  for (const r of (await call('route/search', { date, includeData: '1' })).routes ?? []) routes[s(r.routeID)] = s(r.assignedTech);
  const apptRows = appts.map(a => ({ appointment_id: s(a.appointmentID), day: s(a.date), status: Number(a.status ?? 0), customer_id: s(a.customerID),
    route_id: s(a.routeID), employee_id: routes[s(a.routeID)] || s(a.servicedBy) || null, type_id: s(a.type), subscription_id: s(a.subscriptionID) || null,
    duration: Number(a.duration) || null, synced_at: new Date().toISOString() }));
  await upsert('sales_appts', apptRows);
  // 3. Subscriptions added in the window (soldBy = seller).
  const subs = await searchAll(call, 'subscription', { dateAdded: date }, 'subscription', 'subscriptions');
  const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x !== 0 ? x : null; };
  const subRows = subs.map(x => ({ subscription_id: s(x.subscriptionID), customer_id: s(x.customerID), sold_by: s(x.soldBy) && s(x.soldBy) !== '0' ? s(x.soldBy) : null,
    sold_by2: s(x.soldBy2) && s(x.soldBy2) !== '0' ? s(x.soldBy2) : null, service_id: s(x.serviceID), service_type: s(x.serviceType), frequency: Number(x.frequency ?? 0),
    date_added: ts(x.dateAdded), value: n(x.contractValue) ?? n(x.initialServiceTotal) ?? 0, initial_status: s(x.initialStatusText), active: s(x.active) === '1',
    date_cancelled: ts(x.dateCancelled), last_completed: ts(x.lastCompleted)?.slice(0, 10) ?? null, synced_at: new Date().toISOString() }));
  await upsert('sales_subs', subRows);
  // 4. Employee names for every rep / seller seen.
  const emp = new Set<string>([...apptRows.map(r => r.employee_id), ...subRows.map(r => r.sold_by)].filter((x): x is string => !!x && x !== '0'));
  const { data: known } = await db.from('fr_employees').select('employee_id').gte('synced_at', new Date(Date.now() - 30 * 864e5).toISOString());
  const needEmp = [...emp].filter(e => !(known ?? []).some(k => k.employee_id === e));
  if (needEmp.length) {
    const es = (await call('employee/get', { employeeIDs: JSON.stringify(needEmp.map(Number)) })).employees ?? [];
    await upsert('fr_employees', es.map((e: any) => ({ employee_id: s(e.employeeID), name: `${s(e.fname)} ${s(e.lname)}`.trim(), active: s(e.active) === '1', synced_at: new Date().toISOString() })));
  }
  // 5. Customer names for the drill-down (reuses the schedule board's customer cache; refreshed if older than 30 days).
  const custIds = [...new Set([...apptRows.map(r => r.customer_id), ...subRows.filter(r => r.sold_by && (r.value ?? 0) > 0).map(r => r.customer_id)].filter(Boolean))];
  const have = new Set<string>();
  for (const c of chunks(custIds, 500)) {
    const { data } = await db.from('sched_customers').select('customer_id').in('customer_id', c).gte('synced_at', new Date(Date.now() - 30 * 864e5).toISOString());
    for (const r of data ?? []) have.add(r.customer_id);
  }
  const need = custIds.filter(i => !have.has(i));
  const cs = need.length ? await getMany(call, 'customer/get', 'customerIDs', 'customers', need) : [];
  await upsert('sched_customers', cs.map(c => ({ customer_id: s(c.customerID), name: (s(c.companyName) || `${s(c.fname)} ${s(c.lname)}`).trim(), address: s(c.address), city: s(c.city),
    lat: n(c.lat), lng: n(c.lng), phone: s(c.phone1), email: s(c.email), synced_at: new Date().toISOString() })));
  return { from, to, appts_scanned: scanned.length, sales_appts: apptRows.length, subs: subRows.length, employees: needEmp.length, customers: need.length };
}

// Agent tags live on the customer as FieldRoutes "generic flags" (code = agent name, description = brokerage).
// Reads customers from wdi_flag_todo(): never read, untagged (hourly for Specials and recent WDIs, else nightly), or a WDI in the last 21 days.
async function flags(limit: number) {
  const call = frCall();
  const { data: todo, error } = await db.rpc('wdi_flag_todo', { p_limit: Math.min(Math.max(limit || 1500, 1), 3000) });
  if (error) throw new Error(`wdi_flag_todo: ${error.message}`);
  const ids = (todo ?? []).map((r: any) => s(r.customer_id)).filter(Boolean);
  const { links, overflagged } = await readFlags(call, ids);
  // Replace each customer's flags (a removed tag disappears too), then mark them read.
  for (const c of chunks(ids, 500)) { const { error: e } = await db.from('fr_customer_flags').delete().in('customer_id', c); if (e) throw new Error(`fr_customer_flags: ${e.message}`); }
  const uniq = [...new Map(links.map(l => [`${l.customer_id}|${l.flag_id}`, l])).values()];
  await upsert('fr_customer_flags', uniq);
  const flagIds = [...new Set(uniq.map(l => l.flag_id))];
  const have = new Set<string>();
  for (const c of chunks(flagIds, 500)) { const { data } = await db.from('fr_flags').select('flag_id').in('flag_id', c); for (const r of data ?? []) have.add(r.flag_id); }
  const need = flagIds.filter(f => !have.has(f));
  const meta = need.length ? await getMany(call, 'genericFlag/get', 'genericFlagIDs', 'genericFlags', need) : [];
  await upsert('fr_flags', meta.map((f: any) => ({ flag_id: s(f.genericFlagID), code: s(f.code), description: s(f.description), synced_at: new Date().toISOString() })));
  const now = new Date().toISOString();
  await upsert('fr_customer_flags_checked', ids.map((customer_id: string) => ({ customer_id, checked_at: now })));
  return { customers: ids.length, links: uniq.length, new_flags: meta.length, overflagged };
}

// Leads by source: every customer added in the window, with FR's customer source (customerSource / customerSourceID;
// the older `source` fields are empty, see purchased-leads memory). Also reads their flags (LeadLaunch TFS etc.).
async function leads(from: string, to: string) {
  const call = frCall();
  const date = JSON.stringify({ operator: 'BETWEEN', value: [from, `${to} 23:59:59`] });
  const cs = await searchAll(call, 'customer', { dateAdded: date }, 'customer', 'customers');
  const ids = cs.map(c => s(c.customerID));
  const now = new Date().toISOString();
  const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x !== 0 ? x : null; };
  await upsert('lead_customers', cs.map(c => ({ customer_id: s(c.customerID), date_added: ts(c.dateAdded),
    source_id: s(c.customerSourceID) && s(c.customerSourceID) !== '0' ? s(c.customerSourceID) : (s(c.sourceID) && s(c.sourceID) !== '0' ? s(c.sourceID) : null),
    source: s(c.customerSource) || s(c.source) || null, added_by: s(c.addedByID) || s(c.addedBy) || null, status: s(c.status),
    commercial: s(c.commercialAccount) === '1', zip: s(c.zip) || null, synced_at: now })));
  // Names for the drill-down list (same cache the scorecard uses).
  await upsert('sched_customers', cs.map(c => ({ customer_id: s(c.customerID), name: (s(c.companyName) || `${s(c.fname)} ${s(c.lname)}`).trim(), address: s(c.address), city: s(c.city),
    lat: n(c.lat), lng: n(c.lng), phone: s(c.phone1), email: s(c.email), synced_at: now })));
  // Flags (e.g. "LeadLaunch TFS") on these customers.
  const { links, overflagged } = await readFlags(call, ids);
  for (const c of chunks(ids, 500)) { const { error: e } = await db.from('fr_customer_flags').delete().in('customer_id', c); if (e) throw new Error(`fr_customer_flags: ${e.message}`); }
  const uniq = [...new Map(links.map(l => [`${l.customer_id}|${l.flag_id}`, l])).values()];
  await upsert('fr_customer_flags', uniq);
  const flagIds = [...new Set(uniq.map(l => l.flag_id))];
  const have = new Set<string>();
  for (const c of chunks(flagIds, 500)) { const { data } = await db.from('fr_flags').select('flag_id').in('flag_id', c); for (const r of data ?? []) have.add(r.flag_id); }
  const need = flagIds.filter(f => !have.has(f));
  const meta = need.length ? await getMany(call, 'genericFlag/get', 'genericFlagIDs', 'genericFlags', need) : [];
  await upsert('fr_flags', meta.map((f: any) => ({ flag_id: s(f.genericFlagID), code: s(f.code), description: s(f.description), synced_at: now })));
  // Every subscription these customers have (any date, active or not), for "sold" and "sold value" per lead.
  // Kept in lead_subs, not sales_subs, so the rep scorecard's numbers don't move.
  const subs: any[] = [];
  for (const c of chunks(ids, 300))
    subs.push(...await searchAll(call, 'subscription', { customerIDs: JSON.stringify(c.map(Number)), active: JSON.stringify({ operator: 'IN', value: [0, 1] }) }, 'subscription', 'subscriptions'));
  await upsert('lead_subs', subs.map(x => ({ subscription_id: s(x.subscriptionID), customer_id: s(x.customerID), sold_by: s(x.soldBy) && s(x.soldBy) !== '0' ? s(x.soldBy) : null,
    service_type: s(x.serviceType), frequency: Number(x.frequency ?? 0), date_added: ts(x.dateAdded), value: n(x.contractValue) ?? n(x.initialServiceTotal) ?? 0,
    initial_status: s(x.initialStatusText), active: s(x.active) === '1', last_completed: ts(x.lastCompleted)?.slice(0, 10) ?? null, synced_at: now })));
  return { from, to, customers: cs.length, flags: uniq.length, subs: subs.length, overflagged };
}

Deno.serve(async req => {
  const { data: sec } = await db.from('app_secrets').select('value').eq('key', 'sales_sync').maybeSingle();
  if (!sec?.value || req.headers.get('x-sync-key') !== sec.value) return new Response('forbidden', { status: 403 });
  const b = await req.json().catch(() => ({}));
  try {
    if (b.mode === 'leads' && /^\d{4}-\d{2}-\d{2}$/.test(s(b.from)) && /^\d{4}-\d{2}-\d{2}$/.test(s(b.to))) {
      const out = await leads(b.from, b.to);
      await db.from('sales_log').insert({ kind: 'sync_leads', payload: out });
      return new Response(JSON.stringify({ ok: true, out }));
    }
    if (b.mode === 'flags') {
      const out = await flags(Number(b.limit) || 1500);
      await db.from('sales_log').insert({ kind: 'sync_flags', payload: out });
      return new Response(JSON.stringify({ ok: true, out }));
    }
    if (b.mode !== 'range' || !/^\d{4}-\d{2}-\d{2}$/.test(s(b.from)) || !/^\d{4}-\d{2}-\d{2}$/.test(s(b.to))) return new Response('bad request', { status: 400 });
    const out = await range(b.from, b.to);
    await db.from('sales_log').insert({ kind: 'sync_range', payload: out });
    return new Response(JSON.stringify({ ok: true, out }));
  } catch (e) { await db.from('sales_log').insert({ kind: 'sync_error', payload: { from: b.from, to: b.to, msg: String(e).slice(0, 500) } }); return new Response(JSON.stringify({ ok: false }), { status: 500 }); }
  finally { await logReads(s(b.mode)); }
});
