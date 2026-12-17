// My schedule (Nathan 2026-12-10): a rep's FieldRoutes appointments for the next week, read-only.
// Reps' sales appointments are booked in FieldRoutes on the rep's own route (route.assignedTech = the rep), per Nathan 2026-12-10.
// Each login is matched once to its FieldRoutes employee by first and last name and stored in profiles.fr_employee_id;
// admins can fix a match in the app (set_fr_employee). Nothing is ever written to FieldRoutes.
// Request: POST { profile_id?: string, days?: number }      -> { person, appointments }
//          POST { mode: 'people' }  (admin, manager, office) -> { people }
// The FieldRoutes keys live only in Supabase secrets (FR_SUBDOMAIN, FR_AUTH_KEY, FR_AUTH_TOKEN).

import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

type Row = Record<string, unknown>;
type Profile = { id: string; full_name: string | null; role: string; fr_employee_id: string | null; active: boolean };
const s = (v: unknown) => (v == null ? '' : String(v)).trim();

function fr() {
  const sub = Deno.env.get('FR_SUBDOMAIN'), key = Deno.env.get('FR_AUTH_KEY'), token = Deno.env.get('FR_AUTH_TOKEN');
  if (!sub || !key || !token) return null;
  const base = `https://${sub}.fieldroutes.com/api`;
  return async (path: string, params: Record<string, string>) => {
    const r = await fetch(`${base}/${path}`, { method: 'POST', body: new URLSearchParams({ ...params, authenticationKey: key, authenticationToken: token }) });
    const text = await r.text();
    let d: Row;
    try { d = JSON.parse(text); } catch { throw new Error(`FieldRoutes ${r.status}: ${text.slice(0, 200)}`); }
    if (!r.ok || d.success === false) throw new Error(`FieldRoutes ${path}: ${s(d.errorMessage) || r.status}`);
    return d;
  };
}
type Fr = NonNullable<ReturnType<typeof fr>>;

/** The FieldRoutes employee with this exact first and last name (active), or null when none or more than one. */
async function matchEmployee(call: Fr, fullName: string) {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length < 2) return null;
  const fname = parts[0], lname = parts[parts.length - 1];
  const d = await call('employee/search', { fname, lname, active: '1', includeData: '1' });
  const lc = (x: unknown) => s(x).toLowerCase();
  const rows = ((d.employees ?? []) as Row[]).filter(e => lc(e.lname) === lname.toLowerCase());
  const exact = rows.filter(e => lc(e.fname) === fname.toLowerCase());
  const pick = exact.length === 1 ? exact[0] : rows.length === 1 ? rows[0] : null;
  return pick ? s(pick.employeeID) : null;
}

async function employeeName(call: Fr, id: string) {
  try {
    const d = await call('employee/get', { employeeID: id });
    const e = (d.employee ?? {}) as Row;
    return `${s(e.fname)} ${s(e.lname)}`.trim() || null;
  } catch { return null; }
}

const etDate = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: u } = await db.auth.getUser(jwt);
  if (!u?.user) return json({ error: 'Sign in first.' }, 401);
  const { data: me } = await db.from('profiles').select('id,full_name,role,fr_employee_id,active').eq('id', u.user.id).maybeSingle<Profile>();
  if (!me?.active || me.role === 'crew') return json({ error: 'Your login is not set up for the schedule.' }, 403);
  const call = fr();
  if (!call) return json({ error: 'FieldRoutes is not connected yet' }, 503);
  const seesOthers = ['admin', 'manager', 'office'].includes(me.role);

  let body: Row = {};
  try { body = await req.json(); } catch { /* empty body */ }

  try {
    // The people whose schedule an office user, manager or admin can pick, and how each is matched in FieldRoutes.
    if (body.mode === 'people') {
      if (!seesOthers) return json({ error: 'Only the office, managers and admins can see other schedules.' }, 403);
      const { data } = await db.from('profiles').select('id,full_name,role,fr_employee_id,active').eq('active', true).neq('role', 'crew').order('full_name');
      const people = [];
      for (const p of (data ?? []) as Profile[]) {
        let id = p.fr_employee_id;
        if (!id && p.full_name) {
          id = await matchEmployee(call, p.full_name).catch(() => null);
          if (id) await db.from('profiles').update({ fr_employee_id: id }).eq('id', p.id);
        }
        people.push({ profile_id: p.id, full_name: p.full_name ?? '', role: p.role, fr_employee_id: id, fr_name: id ? await employeeName(call, id) : null });
      }
      return json({ people });
    }

    // Whose schedule: your own, or (office, managers, admins) anyone's.
    let who: Profile = me;
    if (body.profile_id && body.profile_id !== me.id) {
      if (!seesOthers) return json({ error: 'You can only see your own schedule.' }, 403);
      const { data } = await db.from('profiles').select('id,full_name,role,fr_employee_id,active').eq('id', String(body.profile_id)).maybeSingle<Profile>();
      if (!data) return json({ error: 'No such person.' }, 404);
      who = data;
    }
    let emp = who.fr_employee_id;
    if (!emp && who.full_name) {
      emp = await matchEmployee(call, who.full_name);
      if (emp) await db.from('profiles').update({ fr_employee_id: emp }).eq('id', who.id);
    }
    const person = { profile_id: who.id, full_name: who.full_name ?? '', fr_employee_id: emp };
    if (!emp) return json({ person, appointments: [], note: `No FieldRoutes employee named "${who.full_name ?? ''}" was found. An admin can set the match in My schedule, Who is who.` });

    const days = Math.min(14, Math.max(1, Number(body.days) || 7));
    const from = etDate(new Date()), to = etDate(new Date(Date.now() + (days - 1) * 86_400_000));
    // A rep's appointments are the ones on their own route (FieldRoutes route.assignedTech; checked 2026-12-10).
    // FieldRoutes' employeeIDs filter matches whoever booked the appointment, so it is not used.
    const range = JSON.stringify({ operator: 'BETWEEN', value: [from, to] });
    const r = await call('route/search', { date: range, includeData: '1' });
    const routeIds = new Set(((r.routes ?? []) as Row[]).filter(x => s(x.assignedTech) === emp).map(x => s(x.routeID)));
    const d = routeIds.size
      ? await call('appointment/search', { date: range, routeIDs: JSON.stringify([...routeIds].map(Number)), includeData: '1' })
      : { appointments: [] };
    // Keep only this person's appointments (in case the route filter was ignored); drop cancelled ones (status below 0).
    let appts = ((d.appointments ?? []) as Row[])
      .filter(a => routeIds.has(s(a.routeID)) || s(a.assignedTech) === emp)
      .filter(a => Number(a.status ?? 0) >= 0);
    appts.sort((a, b) => `${s(a.date)} ${s(a.start)}`.localeCompare(`${s(b.date)} ${s(b.start)}`));
    appts = appts.slice(0, 60);

    // Service type names (best effort) and each customer's details, for starting a proposal.
    const types: Record<string, string> = {};
    try {
      const t = await call('serviceType/search', { includeData: '1' });
      for (const x of (t.serviceTypes ?? []) as Row[]) types[s(x.typeID)] = s(x.description);
    } catch { /* names are optional */ }
    // One batched customer/get (customerIDs) instead of one call per customer: 40 parallel calls hit FieldRoutes'
    // rate limit and every card showed "Customer" with no name or address (Nathan 2026-12-15).
    const ids = [...new Set(appts.map(a => s(a.customerID)).filter(Boolean))];
    const customers: Record<string, Row> = {};
    if (ids.length) {
      try {
        const cd = await call('customer/get', { customerIDs: JSON.stringify(ids.map(Number)) });
        const list = (cd.customers ?? (cd.customer ? [cd.customer] : [])) as Row[];
        for (const c of list) customers[s(c.customerID)] = c;
        console.log('schedule customers', ids.length, 'asked', list.length, 'found');
      } catch (e) { console.error('customer/get', (e as Error).message); }
    }

    return json({
      person,
      appointments: appts.map(a => {
        const c = customers[s(a.customerID)] ?? {};
        // FieldRoutes often sends end = start when an appointment has no length; show no end time then.
        return {
          appointment_id: s(a.appointmentID), date: s(a.date), start: s(a.start), end: s(a.end) > s(a.start) ? s(a.end) : '', time_window: s(a.timeWindow),
          status: Number(a.status ?? 0) === 1 ? 'completed' : 'pending',
          type: types[s(a.type)] || s(a.serviceType) || 'Appointment',
          notes: s(a.notes || a.appointmentNotes),
          customer: {
            fr_customer_id: s(a.customerID) || null,
            first_name: s(c.fname), last_name: s(c.lname), company: s(c.companyName),
            phone: s(c.phone1), email: s(c.email),
            address: s(c.address), city: s(c.city), state: s(c.state) || 'VA', zip: s(c.zip),
          },
        };
      }),
    });
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
});
