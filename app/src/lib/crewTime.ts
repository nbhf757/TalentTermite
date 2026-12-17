// Truck time for crew leads (Nathan 2026-12-14): where each workday went, from the trucks' GPS. On a job site, driving,
// approved stops (shop, supply houses the office marks), a lunch break, and parked anywhere else (gas stations etc.).
// The crew_time RPC sends the lead's own trucks with every stop, and other crews only as day totals (no places).
import { supabase } from './supabase';

export type StopKind = 'job' | 'approved' | 'break' | 'other';
export type Stop = { start: string; end: string; minutes: number; kind: StopKind; break?: number; label?: string; lat?: number; lon?: number };
/** minutes in the workday (leaving the overnight spot to parking for the night), by kind; driving = the rest */
export type Totals = { span: number; job: number; approved: number; break: number; other: number };
export type TruckDay = Totals & { day: string; truck: string; start: string; end: string; stops: Stop[] | null };
export type CrewDay = Totals & { day: string; crew: string; trucks: number };
export type TimeData = {
  crew: string; from: string; to: string;
  rules: { break_minutes: number; flag_minutes: number; day_onsite_hours: number };
  days: CrewDay[]; trucks: TruckDay[];
  /** on-site minutes per FieldRoutes appointment (busiest truck) */
  onsite: Record<string, number>;
};

export const driving = (t: Totals) => Math.max(0, t.span - t.job - t.approved - t.break - t.other);
export const pctOnSite = (t: Totals) => (t.span > 0 ? t.job / t.span : 0);

/** Sum a set of day totals. */
export function sum(ts: Totals[]): Totals {
  return ts.reduce((a, t) => ({ span: a.span + t.span, job: a.job + t.job, approved: a.approved + t.approved, break: a.break + t.break, other: a.other + t.other }),
    { span: 0, job: 0, approved: 0, break: 0, other: 0 });
}

/** % of truck time on a job site for each crew between two days (inclusive), for the leaderboard; null = no GPS days. */
export function onSiteByCrew(t: TimeData, from: string, to: string): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const d of t.days) if (d.day >= from && d.day <= to) out[d.crew] = 0;
  for (const crew of Object.keys(out)) out[crew] = pctOnSite(sum(t.days.filter(d => d.crew === crew && d.day >= from && d.day <= to)));
  return out;
}

/** The crew's workdays with GPS, newest first. */
export function workdays(t: TimeData, crew = t.crew): CrewDay[] {
  return t.days.filter(d => d.crew === crew).sort((a, b) => b.day.localeCompare(a.day));
}

/** Stops worth a look: parked somewhere that isn't a job, an approved stop or the break, for flag_minutes or more. */
export const flagged = (s: Stop, rules: TimeData['rules']) => s.kind === 'other' && s.minutes - (s.break ?? 0) >= rules.flag_minutes;

/** Expected on-site hours for a visit: its points of a 100-point day x the hours on site a full day should have. */
export const expectedHours = (points: number, rules: TimeData['rules']) => Math.round(points * rules.day_onsite_hours / 10) / 10;

export const fmtMin = (m: number) => (m < 60 ? `${Math.round(m)}m` : `${Math.floor(m / 60)}h${Math.round(m % 60) ? ` ${Math.round(m % 60)}m` : ''}`);
export const mapLink = (lat: number, lon: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;

export async function loadTime(crew?: string): Promise<TimeData> {
  if (!supabase) throw new Error('Not connected');
  const r = await supabase.rpc('crew_time', { p_crew: crew ?? null });
  if (r.error) throw new Error(r.error.message);
  return r.data as TimeData;
}

/** Office: mark a stop's place as approved (supply house etc.) so it stops counting as parked elsewhere. */
export async function approveStop(lat: number, lon: number, name: string) {
  if (!supabase) throw new Error('Not connected');
  const r = await supabase.rpc('crew_approve_stop', { p_lat: lat, p_lon: lon, p_name: name });
  if (r.error) throw new Error(r.error.message);
}

/** Time on site for the crew scoreboard bar (Nathan 2026-12-15: big number + bar vs goal). Per day, the busiest truck
 *  (a crew split over two trucks isn't counted twice, same as the game). Today if it has GPS, else the last workday;
 *  avg = the last 7 days' workdays. Minutes. */
export function siteBar(t: TimeData, today: string) {
  const byDay = new Map<string, TruckDay>();
  for (const x of t.trucks) { const b = byDay.get(x.day); if (!b || x.job > b.job) byDay.set(x.day, x); }
  const days = [...byDay.keys()].sort();
  const day = byDay.has(today) ? today : days.filter(d => d < today).pop();
  if (!day) return null;
  const d = byDay.get(day)!;
  const from = new Date(`${today}T12:00:00Z`); from.setUTCDate(from.getUTCDate() - 7);
  const wk = days.filter(x => x >= from.toISOString().slice(0, 10) && x < today && byDay.get(x)!.job > 0);
  return { day, isToday: day === today, job: d.job, driving: driving(d), goal: t.rules.day_onsite_hours * 60,
    avg: wk.length ? Math.round(wk.reduce((a, x) => a + byDay.get(x)!.job, 0) / wk.length) : null };
}

const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

/** Minutes on a job in each hour from `first` to `last` (inclusive, 24 h clock), from one truck-day's stops. */
export function jobByHour(d: TruckDay | undefined, first = 7, last = 17): { hour: number; minutes: number }[] {
  const out = Array.from({ length: last - first + 1 }, (_, i) => ({ hour: first + i, minutes: 0 }));
  for (const s of d?.stops ?? []) {
    if (s.kind !== 'job') continue;
    const a = toMin(s.start), b = toMin(s.end);
    for (const o of out) o.minutes += Math.max(0, Math.min(b, (o.hour + 1) * 60) - Math.max(a, o.hour * 60));
  }
  return out;
}

/** This week's workdays (Mon-Fri) with job minutes on the busiest truck; null = no GPS that day (yet). */
export function weekSite(t: TimeData, monday: string): { day: string; minutes: number | null }[] {
  return Array.from({ length: 5 }, (_, i) => {
    const d = new Date(`${monday}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + i);
    const day = d.toISOString().slice(0, 10);
    const ts = t.trucks.filter(x => x.day === day);
    return { day, minutes: ts.length ? Math.max(...ts.map(x => x.job)) : null };
  });
}

/** The busiest truck on a day (most job minutes). */
export const busiestTruck = (t: TimeData, day: string) => t.trucks.filter(x => x.day === day).sort((a, b) => b.job - a.job)[0];

/** Off-job minutes per crew-day for the game (Nathan 2026-12-15): 'other' stops (not a job, approved stop or lunch).
 *  A crew split over two trucks is averaged so it isn't charged twice. */
export function offJobFromTime(t: TimeData): { day: string; crew: string; minutes: number }[] {
  return t.days.map(d => ({ day: d.day, crew: d.crew, minutes: Math.round(d.other / Math.max(1, d.trucks)) }));
}

/** The lead's own off-job stops on a day (all their trucks), longest first. */
export const offJobStops = (t: TimeData, day: string): (Stop & { truck: string })[] =>
  t.trucks.filter(x => x.day === day).flatMap(x => (x.stops ?? []).filter(s => s.kind === 'other' && s.minutes - (s.break ?? 0) > 0)
    .map(s => ({ ...s, truck: x.truck }))).sort((a, b) => b.minutes - a.minutes);

/** Pace (Nathan 2026-12-15, replaces the hours-on-site goal): finished points per hour on a job site (busiest truck).
 *  Goal pace = 100 points over the hours a full day should take. Finishing early never hurts. */
export const goalPace = (t: TimeData) => Math.round(100 / t.rules.day_onsite_hours * 10) / 10;
export const pace = (points: number, jobMinutes: number) => (jobMinutes >= 15 ? Math.round(points / (jobMinutes / 60) * 10) / 10 : null);

/** Pace for the scoreboard card: today (else the last workday), and the last 7 workdays' pace from points / hours. */
export function paceCard(t: TimeData, today: string, ptsByDay: Map<string, number>) {
  const b = siteBar(t, today);
  if (!b) return null;
  const from = new Date(`${today}T12:00:00Z`); from.setUTCDate(from.getUTCDate() - 7);
  let pts = 0, mins = 0;
  for (const [day, p] of ptsByDay) {
    if (day < from.toISOString().slice(0, 10) || day >= today) continue;
    const tr = busiestTruck(t, day);
    if (tr && tr.job >= 15) { pts += p; mins += tr.job; }
  }
  const offMin = Math.round(t.days.filter(x => x.day === b.day && x.crew === t.crew).reduce((a, x) => a + x.other / Math.max(1, x.trucks), 0));
  return { ...b, pts: ptsByDay.get(b.day) ?? 0, pace: pace(ptsByDay.get(b.day) ?? 0, b.job), goalPace: goalPace(t),
    avgPace: pace(pts, mins), goalHours: t.rules.day_onsite_hours, offMin, stops: offJobStops(t, b.day) };
}
