// My schedule (Nathan 2026-12-10): the rep's FieldRoutes appointments, read through the fr-my-schedule edge function.
// The last list loaded is kept on the device so it still shows with no signal (crawl spaces).
import type { Customer } from '../screens/CustomerScreen';
import { supabase } from './supabase';

export type Appointment = {
  appointment_id: string; date: string; start: string; end: string; time_window: string;
  status: 'pending' | 'completed'; type: string; notes: string; customer: Customer;
};
export type SchedulePerson = { profile_id: string; full_name: string; fr_employee_id: string | null };
export type ScheduleResult = { person: SchedulePerson; appointments: Appointment[]; note?: string; loadedAt: string };
export type PersonMatch = SchedulePerson & { role: string; fr_name: string | null };

const CACHE = 'talent_schedule_v1';

async function invoke<T>(body: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.functions.invoke('fr-my-schedule', { body });
  if (error) {
    let msg = error.message;
    try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = j.error; } catch { /* keep message */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

export async function loadSchedule(profileId?: string): Promise<ScheduleResult> {
  const r = await invoke<Omit<ScheduleResult, 'loadedAt'>>(profileId ? { profile_id: profileId } : {});
  const out = { ...r, loadedAt: new Date().toISOString() };
  try { localStorage.setItem(`${CACHE}:${profileId ?? 'me'}`, JSON.stringify(out)); } catch { /* storage full */ }
  return out;
}

export function cachedSchedule(profileId?: string): ScheduleResult | null {
  try { return JSON.parse(localStorage.getItem(`${CACHE}:${profileId ?? 'me'}`) ?? 'null'); } catch { return null; }
}

export const loadPeople = () => invoke<{ people: PersonMatch[] }>({ mode: 'people' }).then(r => r.people);

export async function setEmployee(profileId: string, employeeId: string) {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { error } = await supabase.rpc('set_fr_employee', { p_profile: profileId, p_employee: employeeId });
  if (error) throw new Error(error.message);
}

/** "8:30 AM" from "08:30:00"; blank stays blank. */
export function clock(t: string) {
  const m = /^(\d{1,2}):(\d{2})/.exec(t);
  if (!m) return '';
  const h = Number(m[1]), ap = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 || 12}:${m[2]} ${ap}`;
}

/** Appointments grouped by day, in order, with a heading such as "Today", "Tomorrow" or "Fri, Dec 12". */
export function byDay(list: Appointment[], today: string) {
  const tomorrow = new Date(`${today}T12:00:00`);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tmr = tomorrow.toISOString().slice(0, 10);
  const days = new Map<string, Appointment[]>();
  for (const a of [...list].sort((x, y) => `${x.date} ${x.start}`.localeCompare(`${y.date} ${y.start}`))) {
    days.set(a.date, [...(days.get(a.date) ?? []), a]);
  }
  return [...days].map(([date, items]) => ({
    date, items,
    label: date === today ? 'Today' : date === tmr ? 'Tomorrow'
      : new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
  }));
}

/** Today's date in Eastern time, as YYYY-MM-DD. */
export const todayET = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

export const customerName = (c: Customer) => [c.first_name, c.last_name].filter(Boolean).join(' ') || c.company || 'Customer';
