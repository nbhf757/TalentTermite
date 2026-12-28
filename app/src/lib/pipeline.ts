// Job pipeline + crew calendar (Nathan 2026-12-13, modeled on Heartwood's Production Board). Read-only copies of FieldRoutes:
// job_pipeline (one row per sold one-time job) and sched_appt_value (each appointment with crew and estimated $).
import { supabase } from './supabase';
import { CREWS } from './board';

export const STAGES = ['unscheduled', 'scheduled', 'in_progress', 'unpaid', 'paid'] as const;
export type Stage = typeof STAGES[number];
export const STAGE_INFO: Record<Stage | 'callback', { label: string; color: string; hint: string }> = {
  unscheduled: { label: 'Sold, needs a date', color: '#dc2626', hint: 'Sold in FieldRoutes with no visit on the calendar' },
  scheduled: { label: 'Scheduled', color: '#2563eb', hint: 'First visit is booked' },
  in_progress: { label: 'In progress', color: '#d97706', hint: 'On the schedule today, a multi-day job partway done, or a visit not marked done yet' },
  unpaid: { label: 'Done, not paid', color: '#9333ea', hint: 'Work complete, invoice has a balance. TMR (real estate) jobs are usually paid at closing.' },
  paid: { label: 'Paid (last 45 days)', color: '#16a34a', hint: 'Complete and paid in full' },
  callback: { label: 'Callbacks', color: '#db2777', hint: 'Return visits booked or done in the last 14 days ($0, crew time)' },
};
export const STEPS = ['Sold', 'Scheduled', 'Done', 'Invoiced', 'Paid'] as const;

export type Job = {
  subscription_id: string; customer_id: string; customer_name: string | null; address: string | null; city: string | null;
  service_type: string | null; sold_date: string | null; value: number; fr_status: string | null; next_day: string | null;
  next_crew: string | null; next_tech: string | null; done_visits: number; pending_visits: number; last_done: string | null;
  invoice_total: number | null; balance: number | null; stage: Stage; steps_done: number;
  /** First and last day crews were there, counting days FieldRoutes books as standalone visits. */
  worked_from?: string | null; worked_to?: string | null;
  /** Something the office should straighten out in FieldRoutes; see jobNote. */
  flag?: 'worked_not_closed' | 'visit_not_closed' | null; not_closed_day?: string | null;
};
export type Appt = {
  appointment_id: string; day: string; status: number; status_text: string; crew: string; crew_kind: string;
  customer_name: string | null; city: string | null; est_value: number; is_reservice: boolean; is_initial: boolean;
  service_type: string | null; type_name: string | null; subscription_id: string | null;
  /** Visits the job's $ is split across (1 for a one-day job). */
  job_days?: number;
};

const n = (v: unknown) => Number(v ?? 0) || 0;
const DAY = 86_400_000;
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY);

/** Which steps are done, in order, for the chips on a row. */
export function stepState(j: Pick<Job, 'stage' | 'next_day' | 'invoice_total' | 'balance'>): ('done' | 'doing' | 'todo')[] {
  const complete = j.stage === 'unpaid' || j.stage === 'paid';
  const scheduled = complete || j.stage === 'in_progress' || !!j.next_day;
  const invoiced = j.invoice_total != null;
  const paid = j.balance != null && j.balance <= 0.5 && invoiced;
  return [
    'done',
    scheduled ? 'done' : 'todo',
    complete ? 'done' : j.stage === 'in_progress' ? 'doing' : 'todo',
    invoiced ? 'done' : complete ? 'doing' : 'todo',
    paid ? 'done' : invoiced ? 'doing' : 'todo',
  ];
}

/** Days the job has sat in its stage (sold -> today for unscheduled, done -> today for unpaid). */
export function waiting(j: Pick<Job, 'stage' | 'sold_date' | 'last_done'>, today: string): number | null {
  if (j.stage === 'unscheduled' && j.sold_date) return daysBetween(j.sold_date, today);
  if (j.stage === 'unpaid' && j.last_done) return daysBetween(j.last_done, today);
  return null;
}

const mdy = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
/** A plain line on jobs whose FieldRoutes record needs a fix, or null. */
export function jobNote(j: Pick<Job, 'stage' | 'fr_status' | 'invoice_total' | 'flag' | 'worked_from' | 'worked_to' | 'not_closed_day'>): string | null {
  if (j.flag === 'worked_not_closed' && j.worked_from && j.worked_to) {
    const days = j.worked_from === j.worked_to ? `on ${mdy(j.worked_from)}` : `${mdy(j.worked_from)} to ${mdy(j.worked_to)}`;
    return `Crews worked ${days}, but the job's own visit was cancelled${j.invoice_total == null ? ' and no invoice shows in FieldRoutes' : ''}.`;
  }
  if (j.flag === 'visit_not_closed' && j.not_closed_day) return `The ${mdy(j.not_closed_day)} visit is not marked done in FieldRoutes.`;
  if (j.stage === 'unscheduled' && j.fr_status === 'Cancelled') return 'Its visit was cancelled. Book a new date, or close the job in FieldRoutes if it is off.';
  if (j.stage === 'unscheduled' && j.fr_status === 'No Show') return 'Its visit was a no-show. Book a new date, or close the job in FieldRoutes if it is off.';
  return null;
}

/** Jobs grouped by stage with count and $ total; within a stage the oldest waiting / soonest date comes first. */
export function groupStages(jobs: Job[], today: string) {
  return STAGES.map(stage => {
    const list = jobs.filter(j => j.stage === stage).sort((a, b) =>
      stage === 'scheduled' || stage === 'in_progress' ? (a.next_day ?? '').localeCompare(b.next_day ?? '')
        : (waiting(b, today) ?? 0) - (waiting(a, today) ?? 0) || b.value - a.value);
    const total = list.reduce((s, j) => s + (stage === 'unpaid' ? n(j.balance ?? j.value) : n(j.value)), 0);
    return { stage, list, count: list.length, total };
  });
}

/** Top tiles: what needs a date, what's booked in the next 14 days, what's owed, callbacks. */
export function kpis(jobs: Job[], appts: Appt[], today: string) {
  const in14 = (d: string | null) => !!d && d >= today && daysBetween(today, d) <= 14;
  const sum = (l: Job[], f: (j: Job) => number) => l.reduce((s, j) => s + f(j), 0);
  const uns = jobs.filter(j => j.stage === 'unscheduled');
  const unpaid = jobs.filter(j => j.stage === 'unpaid');
  const crewAppts = appts.filter(a => a.crew_kind === 'crew' && a.status === 0 && in14(a.day));
  return {
    needsDate: { count: uns.length, total: sum(uns, j => j.value), stale: uns.filter(j => (waiting(j, today) ?? 0) > 14).length },
    next14: { count: crewAppts.filter(a => !a.is_reservice).length, total: crewAppts.reduce((s, a) => s + n(a.est_value), 0) },
    inProgress: { count: jobs.filter(j => j.stage === 'in_progress').length },
    unpaid: { count: unpaid.length, total: sum(unpaid, j => n(j.balance ?? j.value)), over30: unpaid.filter(j => (waiting(j, today) ?? 0) > 30).length },
    callbacks: { count: callbacks(appts, today).filter(a => a.status === 0).length },
  };
}

/** Crew return visits (reservices) booked ahead or done in the last 14 days. */
export function callbacks(appts: Appt[], today: string) {
  return appts.filter(a => a.is_reservice && a.crew_kind === 'crew' && (a.status === 0 || a.status === 1) && daysBetween(a.day, today) <= 14)
    .sort((a, b) => a.day.localeCompare(b.day));
}

/** Monday of the week that holds `day`. */
export function weekStart(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
export function addDays(day: string, k: number) {
  const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10);
}

/** Calendar rows: the crews (plus any other crew route that has visits that week, e.g. Ian), then pest and WDI totals. */
export function calRows(appts: Appt[]) {
  const extra = [...new Set(appts.filter(a => a.crew_kind === 'crew' && !CREWS.includes(a.crew)).map(a => a.crew))].sort();
  return [...CREWS, ...extra, 'Pest', 'WDI'];
}
const moved = (a: Appt) => /re-?scheduled/i.test(a.status_text);
/** Calendar cells: rows = crews (+ pest, WDI totals), columns = the 5 weekdays. Rescheduled visits are left out (they show on their new day);
 * cancelled crew visits with $ stay, struck through, to show the hole. */
export function weekGrid(appts: Appt[], monday: string) {
  const days = [0, 1, 2, 3, 4].map(k => addDays(monday, k));
  const rows = calRows(appts);
  const rowOf = (a: Appt) => (a.crew_kind === 'crew' ? a.crew : a.crew_kind === 'pest' ? 'Pest' : a.crew_kind === 'wdi' ? 'WDI' : null);
  const cells: Record<string, Record<string, Appt[]>> = {};
  for (const r of rows) cells[r] = Object.fromEntries(days.map(d => [d, [] as Appt[]]));
  for (const a of appts) {
    const r = rowOf(a);
    if (!r || !cells[r]?.[a.day] || moved(a)) continue;
    if (a.status === 0 || a.status === 1 || (a.status === -2 && n(a.est_value) > 0 && a.crew_kind === 'crew')) cells[r][a.day].push(a);
  }
  for (const r of rows) for (const d of days) cells[r][d].sort((a, b) => n(b.est_value) - n(a.est_value));
  const live = (a: Appt) => a.status === 0 || a.status === 1;
  const cellTotal = (r: string, d: string) => cells[r][d].filter(live).reduce((t, a) => t + n(a.est_value), 0);
  const dayTotal = Object.fromEntries(days.map(d => [d, rows.reduce((s, r) => s + cellTotal(r, d), 0)]));
  return { days, rows, cells, dayTotal, cellTotal };
}

/** The week to open on: this week on weekdays, next week on a weekend. */
export function defaultWeek(today: string) {
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  return dow === 0 || dow === 6 ? addDays(weekStart(today), 7) : weekStart(today);
}

/** Short label for a calendar block: last name, or the street for address-named (TMR) customers, or the email's name. */
export function shortName(s: string | null, type?: string | null) {
  const x = (s ?? '').trim();
  if (!x) return (type ?? '—').replace(/^General Service-? ?/, '');
  if (x.includes('@')) return x.split('@')[0];
  const addr = x.match(/^\d{5}\s+\d+\S*\s+(.+)$/);
  if (addr) return addr[1];
  const p = x.split(/\s+/);
  return p.length > 1 && !/llc|inc|properties|group|realty|homes/i.test(x) ? p[p.length - 1] : x;
}

const db = () => { if (!supabase) throw new Error('The app is not connected to the server.'); return supabase; };

export async function loadPipeline(today: string) {
  const s = db();
  const [jobs, appts] = await Promise.all([
    s.from('job_pipeline').select('*'),
    s.from('sched_appt_value').select('appointment_id,day,status,status_text,crew,crew_kind,customer_name,city,est_value,is_reservice,is_initial,service_type,type_name,subscription_id,job_days')
      .gte('day', addDays(today, -14)).lte('day', addDays(today, 30)),
  ]);
  for (const r of [jobs, appts]) if (r.error) throw new Error(r.error.message);
  return {
    jobs: (jobs.data ?? []).map(j => ({ ...j, value: n(j.value), balance: j.balance == null ? null : n(j.balance), invoice_total: j.invoice_total == null ? null : n(j.invoice_total) })) as Job[],
    appts: (appts.data ?? []).map(a => ({ ...a, est_value: n(a.est_value) })) as Appt[],
  };
}

export async function loadWeek(monday: string) {
  const s = db();
  const [appts, weather] = await Promise.all([
    s.from('sched_appt_value').select('appointment_id,day,status,status_text,crew,crew_kind,customer_name,city,est_value,is_reservice,is_initial,service_type,type_name,subscription_id,job_days')
      .gte('day', monday).lte('day', addDays(monday, 4)),
    s.from('sched_weather').select('day,precip_prob,precip_in,wind_mph').gte('day', monday).lte('day', addDays(monday, 4)),
  ]);
  for (const r of [appts, weather]) if (r.error) throw new Error(r.error.message);
  return { appts: (appts.data ?? []).map(a => ({ ...a, est_value: n(a.est_value) })) as Appt[], weather: weather.data ?? [] };
}

/** Reps' week (John Tessier 2026-12-28): crew visits with names only, from crew_calendar_names (no $; est_value is 1/0, not money). */
export async function loadWeekNames(monday: string) {
  const r = await db().rpc('crew_calendar_names', { d_from: monday, d_to: addDays(monday, 4) });
  if (r.error) throw new Error(r.error.message);
  return { appts: ((r.data ?? []) as Appt[]).map(a => ({ ...a, est_value: n(a.est_value) })), weather: [] };
}
