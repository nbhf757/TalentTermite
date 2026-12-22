// Schedule gap board (Nathan 2026-12-13). READ-ONLY against FieldRoutes and Open-Meteo; nothing is ever written to FieldRoutes.
// Called only by pg_cron (sched_sync_*) with header x-sync-key = app_secrets.sched_sync. Deployed with verify_jwt = false.
// POST {mode:'appts', from, to}   appointments in the range (pending, completed, cancelled) + their subscriptions and customers
// POST {mode:'pool', since}       active one-time subscriptions added since `since` (sold work; the SQL view decides what is unscheduled)
// POST {mode:'tickets', since}  invoices (total, balance) for one-time jobs completed since `since`, for the pipeline's Paid / Unpaid stages
// POST {mode:'weather'}           16-day daily forecast for Hampton Roads (Open-Meteo, free, no key)
// FieldRoutes echoes the API key in every reply's `params`; only the fields we need are stored, never `params`.
import { createClient } from 'npm:@supabase/supabase-js@2';
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const s = (v: unknown) => (v == null ? '' : String(v)).trim();
const ts = (v: unknown) => { const x = s(v); return !x || x.startsWith('0000') ? null : x; };
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n !== 0 ? n : null; };
const log = (kind: string, payload: unknown) => db.from('sched_log').insert({ kind, payload });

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
type Call = ReturnType<typeof frCall>;
const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

async function getMany(call: Call, path: string, idParam: string, prop: string, ids: string[]) {
  const out: any[] = [];
  for (const c of chunks(ids, 1000)) out.push(...((await call(path, { [idParam]: JSON.stringify(c.map(Number)) }))[prop] ?? []));
  return out;
}

async function saveSubs(call: Call, ids: string[]) {
  const subs = await getMany(call, 'subscription/get', 'subscriptionIDs', 'subscriptions', ids);
  const rows = subs.map(x => ({ subscription_id: s(x.subscriptionID), customer_id: s(x.customerID), service_id: s(x.serviceID), active: s(x.active) === '1',
    frequency: Number(x.frequency ?? 0), date_added: ts(x.dateAdded), raw: x, synced_at: new Date().toISOString() }));
  for (const c of chunks(rows, 500)) { const { error } = await db.from('sched_subs').upsert(c); if (error) throw new Error(error.message); }
  return subs;
}

async function saveCustomers(call: Call, ids: string[]) {
  const have = new Set<string>();
  // Customers synced in the last 7 days are reused (saves FieldRoutes reads).
  for (const c of chunks(ids, 500)) {
    const { data } = await db.from('sched_customers').select('customer_id').in('customer_id', c).gte('synced_at', new Date(Date.now() - 7 * 864e5).toISOString());
    for (const r of data ?? []) have.add(r.customer_id);
  }
  const need = ids.filter(i => !have.has(i));
  const cs = need.length ? await getMany(call, 'customer/get', 'customerIDs', 'customers', need) : [];
  const rows = cs.map(c => ({ customer_id: s(c.customerID), name: (s(c.companyName) || `${s(c.fname)} ${s(c.lname)}`).trim(), address: s(c.address), city: s(c.city),
    lat: num(c.lat), lng: num(c.lng), phone: s(c.phone1), email: s(c.email), synced_at: new Date().toISOString() }));
  for (const c of chunks(rows, 500)) { const { error } = await db.from('sched_customers').upsert(c); if (error) throw new Error(error.message); }
}

async function appts(from: string, to: string) {
  const call = frCall();
  const date = JSON.stringify({ operator: 'BETWEEN', value: [from, to] });
  const ids = new Set<string>();
  for (const status of [null, '0', '1', '-2', '2']) {
    const p: Record<string, string> = { date }; if (status) p.status = status;
    for (const id of (await call('appointment/search', p)).appointmentIDs ?? []) ids.add(String(id));
  }
  const list = await getMany(call, 'appointment/get', 'appointmentIDs', 'appointments', [...ids]);
  // Appointments we still hold in this range that the search no longer returns were moved out of the range or removed in FieldRoutes.
  // Ask FieldRoutes for each one: a moved one gets its real day, one FieldRoutes no longer has becomes status -3 (Dylan 2026-12-22).
  const missing: string[] = [];
  for (let i = 0; ids.size; i += 1000) {
    const { data, error } = await db.from('sched_appts').select('appointment_id').gte('day', from).lte('day', to).neq('status', -3).order('appointment_id').range(i, i + 999);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) if (!ids.has(r.appointment_id)) missing.push(r.appointment_id);
    if ((data ?? []).length < 1000) break;
  }
  const found = missing.length ? await getMany(call, 'appointment/get', 'appointmentIDs', 'appointments', missing) : [];
  list.push(...found);
  const foundIds = new Set(found.map(x => s(x.appointmentID)));
  const gone = missing.filter(i => !foundIds.has(i));
  const rt = await call('route/search', { date, includeData: '1' });
  const routes: Record<string, any> = {}; for (const r of rt.routes ?? []) routes[s(r.routeID)] = r;
  const farRoutes = [...new Set(found.map(x => s(x.routeID)).filter(r => r && r !== '0' && !routes[r]))];
  if (farRoutes.length) try { for (const r of await getMany(call, 'route/get', 'routeIDs', 'routes', farRoutes)) routes[s(r.routeID)] = r; } catch { /* tech fills in once the day is in range */ }
  const empIds = new Set<string>(); for (const r of Object.values(routes)) if (s(r.assignedTech) && s(r.assignedTech) !== '0') empIds.add(s(r.assignedTech));
  const emps: Record<string, string> = {};
  if (empIds.size) for (const e of (await call('employee/get', { employeeIDs: JSON.stringify([...empIds].map(Number)) })).employees ?? []) emps[s(e.employeeID)] = `${s(e.fname)} ${s(e.lname)}`.trim();
  const types: Record<string, string> = {}; try { for (const x of (await call('serviceType/search', { includeData: '1' })).serviceTypes ?? []) types[s(x.typeID)] = s(x.description); } catch { /* optional */ }
  const subIds = [...new Set(list.map(x => s(x.subscriptionID)).filter(x => x && x !== '-1' && x !== '0'))];
  if (subIds.length) await saveSubs(call, subIds);
  const custIds = [...new Set(list.map(x => s(x.customerID)).filter(Boolean))];
  await saveCustomers(call, custIds);
  // In chunks: a reply is capped at 1000 rows, which left the names blank on stops past the first 1000 customers.
  const cm: Record<string, any> = {};
  for (const c of chunks(custIds, 500)) {
    const { data, error } = await db.from('sched_customers').select('customer_id,name,address,city,lat,lng').in('customer_id', c);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) cm[r.customer_id] = r;
  }
  const rows = list.map(x => {
    const r = routes[s(x.routeID)] ?? {}; const c = cm[s(x.customerID)] ?? {}; const tech = s(r.assignedTech);
    return { appointment_id: s(x.appointmentID), day: s(x.date) || null, status: Number(x.status ?? 0), status_text: s(x.statusText), customer_id: s(x.customerID),
      customer_name: c.name ?? null, address: c.address ?? null, city: c.city ?? null, lat: c.lat ?? null, lng: c.lng ?? null,
      route_id: s(x.routeID), tech_id: tech, tech_name: emps[tech] ?? null, type_id: s(x.type), type_name: types[s(x.type)] ?? null, is_initial: s(x.isInitial) === '1',
      subscription_id: s(x.subscriptionID), ticket_id: s(x.ticketID) || null, duration: Number(x.duration) || null, start_time: s(x.start), end_time: s(x.end),
      reservice_reason_id: s(x.reserviceReasonID) || null, cancellation_reason_id: s(x.cancellationReasonID) || null,
      date_cancelled: ts(x.dateCancelled), date_added: ts(x.dateAdded), date_updated: ts(x.dateUpdated), raw: x, synced_at: new Date().toISOString() };
  });
  for (const c of chunks(rows, 500)) { const { error } = await db.from('sched_appts').upsert(c); if (error) throw new Error(error.message); }
  for (const c of chunks(gone, 200)) {
    const { error } = await db.from('sched_appts').update({ status: -3, status_text: 'Removed in FieldRoutes', synced_at: new Date().toISOString() }).in('appointment_id', c);
    if (error) throw new Error(error.message);
  }
  return { from, to, appts: rows.length, rechecked: found.length, removed: gone.length, subs: subIds.length, customers: custIds.length };
}

async function pool(since: string) {
  const call = frCall();
  const ids = ((await call('subscription/search', { active: '1', frequency: '0', dateAdded: JSON.stringify({ operator: '>=', value: since }) })).subscriptionIDs ?? []).map(String);
  const subs = ids.length ? await saveSubs(call, ids) : [];
  await saveCustomers(call, [...new Set(subs.map(x => s(x.customerID)).filter(Boolean))]);
  return { since, subs: ids.length };
}

async function tickets(since: string) {
  const call = frCall();
  const { data: subs, error } = await db.from('sched_subs').select('subscription_id,customer_id,raw').eq('frequency', 0).gte('raw->>lastCompleted', since);
  if (error) throw new Error(error.message);
  const apptSub: Record<string, string> = {};
  for (const x of subs ?? []) for (const a of s(x.raw?.completedAppointmentIDs).split(',').map(s).filter(Boolean)) apptSub[a] = x.subscription_id;
  const ap = Object.keys(apptSub).length ? await getMany(call, 'appointment/get', 'appointmentIDs', 'appointments', Object.keys(apptSub)) : [];
  const tAppt: Record<string, any> = {}; for (const a of ap) if (s(a.ticketID) && s(a.ticketID) !== '0') tAppt[s(a.ticketID)] = a;
  const tk = Object.keys(tAppt).length ? await getMany(call, 'ticket/get', 'ticketIDs', 'tickets', Object.keys(tAppt)) : [];
  const rows = tk.map(t => { const a = tAppt[s(t.ticketID)] ?? {};
    return { ticket_id: s(t.ticketID), customer_id: s(t.customerID), subscription_id: apptSub[s(a.appointmentID)] || (Number(t.subscriptionID) > 0 ? s(t.subscriptionID) : null), appointment_id: s(a.appointmentID) || null,
      service_day: s(a.date) || null, total: Number(t.total ?? 0), balance: Number(t.balance ?? 0), invoice_date: ts(t.invoiceDate), date_created: ts(t.dateCreated),
      synced_at: new Date().toISOString() }; });
  for (const c of chunks(rows, 500)) { const { error } = await db.from('sched_tickets').upsert(c); if (error) throw new Error(error.message); }
  return { since, subs: subs?.length ?? 0, appts: ap.length, tickets: rows.length };
}

async function weather() {
  const r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=36.85&longitude=-76.20&daily=precipitation_probability_max,precipitation_sum,wind_speed_10m_max,weather_code&precipitation_unit=inch&wind_speed_unit=mph&timezone=America%2FNew_York&forecast_days=16');
  if (!r.ok) throw new Error('weather ' + r.status);
  const d = (await r.json()).daily;
  const rows = d.time.map((day: string, i: number) => ({ day, precip_prob: d.precipitation_probability_max[i], precip_in: d.precipitation_sum[i], wind_mph: d.wind_speed_10m_max[i], code: d.weather_code[i], synced_at: new Date().toISOString() }));
  const { error } = await db.from('sched_weather').upsert(rows); if (error) throw new Error(error.message);
  return { days: rows.length };
}

Deno.serve(async req => {
  const { data: sec } = await db.from('app_secrets').select('value').eq('key', 'sched_sync').maybeSingle();
  if (!sec?.value || req.headers.get('x-sync-key') !== sec.value) return new Response('forbidden', { status: 403 });
  // One-time cleanup (Nathan OK'd 2026-12-13): the first probe logged a raw FieldRoutes reply that echoed the API key.
  await db.from('sched_log').delete().in('kind', ['probe', 'probe_error']);
  const b = await req.json().catch(() => ({}));
  try {
    let out: unknown;
    if (b.mode === 'appts') out = await appts(b.from, b.to);
    else if (b.mode === 'pool') out = await pool(b.since);
    else if (b.mode === 'tickets') out = await tickets(b.since);
    else if (b.mode === 'weather') out = await weather();
    else if (b.mode === 'cleanup') out = { cleaned: true };
    else return new Response('unknown mode', { status: 400 });
    await log('sync_' + b.mode, out);
    return new Response(JSON.stringify({ ok: true, out }));
  } catch (e) { await log('sync_error', { mode: b.mode, msg: String(e).slice(0, 500) }); return new Response(JSON.stringify({ ok: false }), { status: 500 }); }
});
