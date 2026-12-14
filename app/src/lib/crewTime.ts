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
