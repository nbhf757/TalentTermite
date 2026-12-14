// GPS on-site hours per job (Nathan 2026-12-12). READ-ONLY against Raven Connected (Klashwerks) and FieldRoutes.
// Called only by pg_cron (gps_nightly / gps_backfill_step) with header x-sync-key = app_secrets.gps_sync.
// Writes internal tables: gps_stops, gps_truck_days, gps_fr_appts, gps_probe_log (errors). job_site_visits is built in SQL
// by refresh_job_site_visits(). Secrets: RAVEN_API_KEY, RAVEN_API_SECRET, FR_SUBDOMAIN, FR_AUTH_KEY, FR_AUTH_TOKEN.
// POST {mode:'raven_days', items:[{raven,name,day}]}   parked stops per truck-day (ET); keep items <= ~10 per call (wall clock)
// POST {mode:'fr_range', from, to}                     FieldRoutes appointments + customer map points for the range
// Deployed with verify_jwt = false (the x-sync-key check is the auth).
import { createClient } from 'npm:@supabase/supabase-js@2';
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const log = (kind: string, payload: unknown) => db.from('gps_probe_log').insert({ kind, payload });
const s = (v: unknown) => (v == null ? '' : String(v)).trim();
const RAVEN = 'https://api.klashwerks.com/user-v1';
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// Klashwerks rate-limits (429) when many truck-days run at once; back off and retry.
async function ravenFetch(url: string, init: RequestInit = {}) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, init);
    if (r.status !== 429 || i >= 8) return r;
    const ra = Number(r.headers.get('retry-after')); await sleep(ra > 0 ? ra * 1000 : 1500 * (i + 1));
  }
}
async function ravenToken() {
  const r = await ravenFetch(`${RAVEN}/auth/token`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: { key: Deno.env.get('RAVEN_API_KEY')!.trim(), secret: Deno.env.get('RAVEN_API_SECRET')!.trim() } }) });
  if (!r.ok) throw new Error('raven auth ' + r.status);
  return (await r.json()).token as string;
}
function etMidnight(day: string) {
  for (const off of [5, 4]) { const d = new Date(`${day}T0${off}:00:00Z`); if (d.toLocaleString('en-US', { timeZone: 'America/New_York', hour: '2-digit', hour12: false }).startsWith('00')) return d; }
  return new Date(`${day}T05:00:00Z`);
}
function dist(a: number, b: number, c: number, d: number) { const t = Math.PI / 180; const x = (d - b) * t * Math.cos(((a + c) / 2) * t), y = (c - a) * t; return Math.sqrt(x * x + y * y) * 6371000; }

async function ravenDay(tok: string, raven: string, name: string, day: string) {
  const start = Math.floor(etMidnight(day).getTime() / 1000), end = start + 86400 - 1;
  const pts: { t: number; lat: number; lon: number }[] = [];
  for (let off = 0; off < 60000; off += 1000) {
    const r = await ravenFetch(`${RAVEN}/ravens/${raven}/telematics/gps?start_timestamp=${start}&end_timestamp=${end}&limit=1000&offset=${off}`, { headers: { Authorization: `Bearer ${tok}` } });
    if (!r.ok) throw new Error('gps ' + r.status + ' ' + (await r.text()).slice(0, 200));
    const j = await r.json(); const rows = j.results ?? [];
    for (const p of rows) if (p.latitude && p.longitude) pts.push({ t: Date.parse(p.timestamp), lat: p.latitude, lon: p.longitude });
    if (rows.length < 1000) break;
  }
  pts.sort((a, b) => a.t - b.t);
  // A stop = consecutive points within 120 m of the first point, lasting 8+ minutes.
  const stops: any[] = []; let c: typeof pts = [];
  const close = () => {
    if (c.length < 2) return;
    const mins = (c[c.length - 1].t - c[0].t) / 60000;
    if (mins < 8) return;
    const la = c.map(p => p.lat).sort((a, b) => a - b), lo = c.map(p => p.lon).sort((a, b) => a - b);
    stops.push({ raven_id: raven, raven_name: name, day, arrive: new Date(c[0].t).toISOString(), depart: new Date(c[c.length - 1].t).toISOString(), minutes: Math.round(mins * 10) / 10, lat: la[la.length >> 1], lon: lo[lo.length >> 1], n_points: c.length });
  };
  for (const p of pts) { if (c.length && dist(c[0].lat, c[0].lon, p.lat, p.lon) <= 120) c.push(p); else { close(); c = [p]; } }
  close();
  await db.from('gps_stops').delete().eq('raven_id', raven).eq('day', day);
  if (stops.length) { const { error } = await db.from('gps_stops').insert(stops); if (error) throw new Error(error.message); }
  await db.from('gps_truck_days').upsert({ raven_id: raven, day, points: pts.length, stops: stops.length, synced_at: new Date().toISOString() });
}

function frCall() {
  const sub = Deno.env.get('FR_SUBDOMAIN'), key = Deno.env.get('FR_AUTH_KEY'), token = Deno.env.get('FR_AUTH_TOKEN');
  const base = `https://${sub}.fieldroutes.com/api`;
  return async (path: string, params: Record<string, string>) => {
    const r = await fetch(`${base}/${path}`, { method: 'POST', body: new URLSearchParams({ ...params, authenticationKey: key!, authenticationToken: token! }) });
    const text = await r.text(); let d: any; try { d = JSON.parse(text); } catch { throw new Error(`FR ${r.status}: ${text.slice(0, 200)}`); }
    if (!r.ok || d.success === false) throw new Error(`FR ${path}: ${s(d.errorMessage) || r.status}`);
    return d;
  };
}

async function frRange(from: string, to: string) {
  const call = frCall();
  const range = JSON.stringify({ operator: 'BETWEEN', value: [from, to] });
  const a = await call('appointment/search', { date: range });
  const ids: string[] = (a.appointmentIDs ?? []).map(String);
  const appts: any[] = [];
  for (let i = 0; i < ids.length; i += 1000) appts.push(...((await call('appointment/get', { appointmentIDs: JSON.stringify(ids.slice(i, i + 1000).map(Number)) })).appointments ?? []));
  const rt = await call('route/search', { date: range, includeData: '1' });
  const routes: Record<string, any> = {}; for (const r of rt.routes ?? []) routes[s(r.routeID)] = r;
  const empIds = new Set<string>(); for (const r of Object.values(routes)) if (s(r.assignedTech)) empIds.add(s(r.assignedTech)); for (const x of appts) if (s(x.servicedBy)) empIds.add(s(x.servicedBy));
  const emps: Record<string, string> = {};
  const eg = await call('employee/get', { employeeIDs: JSON.stringify([...empIds].map(Number)) }).catch(() => ({ employees: [] }));
  for (const e of eg.employees ?? []) emps[s(e.employeeID)] = `${s(e.fname)} ${s(e.lname)}`.trim();
  const types: Record<string, string> = {}; try { for (const x of (await call('serviceType/search', { includeData: '1' })).serviceTypes ?? []) types[s(x.typeID)] = s(x.description); } catch { /* optional */ }
  const cids = [...new Set(appts.map(x => s(x.customerID)).filter(Boolean))];
  const cust: Record<string, any> = {};
  for (let i = 0; i < cids.length; i += 1000) for (const c of (await call('customer/get', { customerIDs: JSON.stringify(cids.slice(i, i + 1000).map(Number)) })).customers ?? []) cust[s(c.customerID)] = c;
  const rows = appts.map(x => {
    const c = cust[s(x.customerID)] ?? {}; const r = routes[s(x.routeID)] ?? {};
    return { appointment_id: s(x.appointmentID), day: s(x.date) || null, customer_id: s(x.customerID), lat: Number(c.lat) || null, lng: Number(c.lng) || null,
      address: `${s(c.address)}, ${s(c.city)}`, route_id: s(x.routeID), tech_id: s(r.assignedTech), tech_name: emps[s(r.assignedTech)] ?? null,
      serviced_by: s(x.servicedBy), serviced_by_name: emps[s(x.servicedBy)] ?? null, type_id: s(x.type), type_name: types[s(x.type)] ?? null,
      status: Number(x.status ?? 0), time_in: s(x.timeIn) || s(x.checkIn), time_out: s(x.timeOut) || s(x.checkOut), duration: Number(x.duration) || null, raw: x };
  });
  for (let i = 0; i < rows.length; i += 500) { const { error } = await db.from('gps_fr_appts').upsert(rows.slice(i, i + 500)); if (error) throw new Error(error.message); }
  return { from, to, appts: rows.length };
}

Deno.serve(async req => {
  const { data: sec } = await db.from('app_secrets').select('value').eq('key', 'gps_sync').maybeSingle();
  if (!sec?.value || req.headers.get('x-sync-key') !== sec.value) return new Response('forbidden', { status: 403 });
  const b = await req.json().catch(() => ({}));
  try {
    if (b.mode === 'raven_days') {
      const tok = await ravenToken();
      for (const it of b.items ?? []) { try { await ravenDay(tok, it.raven, it.name, it.day); } catch (e) { await log('gps_sync_error', { req: it, msg: String(e) }); } }
    } else if (b.mode === 'fr_range') {
      await log('gps_sync_fr', await frRange(b.from, b.to));
    } else return new Response('unknown mode', { status: 400 });
    return new Response(JSON.stringify({ ok: true }));
  } catch (e) { await log('gps_sync_error', { req: b, msg: String(e) }); return new Response(JSON.stringify({ ok: false }), { status: 500 }); }
});
