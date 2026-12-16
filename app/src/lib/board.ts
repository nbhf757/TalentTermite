// Schedule gap board (Nathan 2026-12-13): booked $ per workday and crew against the daily goal, a fill list for short days,
// and callback (reservice) root-cause tagging. Read-only toward FieldRoutes; data comes from the schedule-sync copies.
import { supabase } from './supabase';

export type DayCrew = {
  day: string; crew: string; crew_kind: string; appts: number; cancelled: number; booked_value: number | null; cancelled_value: number | null;
  booked_minutes: number | null; reservices: number; center_lat: number | null; center_lng: number | null;
};
export type Weather = { day: string; precip_prob: number | null; precip_in: number | null; wind_mph: number | null };
export type Fill = {
  subscription_id: string; customer_id: string; customer_name: string | null; address: string | null; city: string | null;
  lat: number | null; lng: number | null; phone: string | null; service_type: string | null; why: string; value: number; sold_on: string;
};
export type Callback = {
  appointment_id: string; day: string; type_name: string; tech_name: string | null; crew: string; customer_name: string | null;
  address: string | null; city: string | null; notes: string | null; cause: string | null; tag_note: string | null;
};

export const CREWS = ['Vanguard', 'Damage Control', 'Crawl Force', 'Burke (floater)']; // Vanguard = Nelson, Damage Control = William Silva (renamed from Sonic, Nathan 2026-12-16), Crawl Force = Kyle (was Wood crew, Nathan 2026-12-16)
/** A full crew day's booked work, used to flag a light day (about 6 on-site hours at Nov 2026 crew rates). */
export const CREW_DAY_TARGET = 5000;
export const CALLBACK_CAUSES = [
  'Workmanship: missed or incomplete work',
  'Equipment: dehu, sump or pump failure',
  'Water event or weather',
  'Customer expectations or customer-caused',
  'Material or product problem',
  'Pest pressure, not our miss',
  'Other',
];

const n = (v: unknown) => Number(v ?? 0) || 0;

/** The next `count` weekdays starting at `from` (YYYY-MM-DD), skipping Christmas and New Year's Day. */
export function workdays(from: string, count: number): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T12:00:00Z`);
  while (out.length < count) {
    const iso = d.toISOString().slice(0, 10);
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6 && !/-12-25$|-01-01$/.test(iso)) out.push(iso);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** Workdays in the month of `day` (Mon-Fri, minus Christmas, New Year's, Thanksgiving Thu+Fri). */
export function monthWorkdays(day: string): string[] {
  const [y, m] = day.split('-').map(Number);
  const out: string[] = [];
  const d = new Date(Date.UTC(y, m - 1, 1, 12));
  while (d.getUTCMonth() === m - 1) {
    const iso = d.toISOString().slice(0, 10), dow = d.getUTCDay(), date = d.getUTCDate();
    const thanksgiving = m === 11 && dow === 4 && date >= 22 && date <= 28;
    const dayAfter = m === 11 && dow === 5 && date >= 23 && date <= 29;
    if (dow !== 0 && dow !== 6 && !/-12-25$|-01-01$/.test(iso) && !thanksgiving && !dayAfter) out.push(iso);
    d.setUTCDate(date + 1);
  }
  return out;
}

export type DaySummary = { day: string; total: number; crews: Record<string, DayCrew | undefined>; other: number; cancelledValue: number; reservices: number };

/** One row per day: company total and each crew's line. */
export function summarizeDays(rows: DayCrew[], days: string[]): DaySummary[] {
  return days.map(day => {
    const r = rows.filter(x => x.day === day);
    const crews: Record<string, DayCrew | undefined> = {};
    for (const c of CREWS) crews[c] = r.find(x => x.crew === c);
    const total = r.reduce((a, x) => a + n(x.booked_value), 0);
    const other = r.filter(x => !CREWS.includes(x.crew)).reduce((a, x) => a + n(x.booked_value), 0);
    return { day, total, crews, other, cancelledValue: r.reduce((a, x) => a + n(x.cancelled_value), 0), reservices: r.reduce((a, x) => a + n(x.reservices), 0) };
  });
}

/** Month pace: done so far (days before today) + booked for the rest of the month, against the goal. */
export function monthPace(rows: DayCrew[], today: string, goal: number) {
  const mdays = monthWorkdays(today);
  const month = today.slice(0, 7);
  const inMonth = rows.filter(r => r.day.startsWith(month));
  const done = inMonth.filter(r => r.day < today).reduce((a, x) => a + n(x.booked_value), 0);
  const booked = inMonth.filter(r => r.day >= today).reduce((a, x) => a + n(x.booked_value), 0);
  const left = mdays.filter(d => d >= today).length;
  const projected = done + booked;
  return { done, booked, projected, gap: Math.max(0, goal - projected), workdaysLeft: left, neededPerDay: left ? Math.max(0, goal - done) / left : 0 };
}

/** Miles between two points. */
export function miles(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const t = Math.PI / 180, R = 3958.8;
  const dLat = (b.lat - a.lat) * t, dLng = (b.lng - a.lng) * t;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Rain risk for outdoor work: 60%+ chance or a quarter inch+. */
export const rainy = (w?: Weather) => !!w && (n(w.precip_prob) >= 60 || n(w.precip_in) >= 0.25);
/** Work that can't happen in the rain (drainage, French drains, gutters, exterior). Crawlspace and attic work can. */
export const outdoor = (type?: string | null) => /drain|gutter|exterior|grading|downspout|french/i.test(type ?? '');

/** Fill candidates for one crew-day: biggest value first, nearest to that day's other stops as the tie-break; outdoor work skipped on a rain day. */
export function rankFill(list: Fill[], center: { lat: number; lng: number } | null, w?: Weather) {
  return list
    .filter(f => !(rainy(w) && outdoor(f.service_type)))
    .map(f => ({ ...f, miles: center && f.lat && f.lng ? Math.round(miles(center, { lat: f.lat, lng: f.lng })) : null }))
    .sort((a, b) => b.value - a.value || (a.miles ?? 999) - (b.miles ?? 999));
}

/** Callbacks per cause and per crew, for the weekly review. */
export function callbackSummary(list: Callback[]) {
  const byCause: Record<string, number> = {}, byCrew: Record<string, number> = {};
  for (const c of list) {
    const k = c.cause ?? 'Not tagged yet';
    byCause[k] = (byCause[k] ?? 0) + 1;
    byCrew[c.crew] = (byCrew[c.crew] ?? 0) + 1;
  }
  return { total: list.length, untagged: list.filter(c => !c.cause).length, byCause, byCrew };
}

export const todayET = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

const db = () => { if (!supabase) throw new Error('The app is not connected to the server.'); return supabase; };

export async function loadBoard(from: string, to: string) {
  const supabase = db();
  const monthStart = `${from.slice(0, 7)}-01`;
  const [days, weather, fill, goal, sync] = await Promise.all([
    supabase.from('sched_day_board').select('*').gte('day', monthStart < from ? monthStart : from).lte('day', to),
    supabase.from('sched_weather').select('day,precip_prob,precip_in,wind_mph').gte('day', from).lte('day', to),
    supabase.from('sched_fill_list').select('*').order('value', { ascending: false }),
    supabase.from('sched_settings').select('value').eq('key', 'goal').maybeSingle(),
    supabase.from('sched_appts').select('synced_at').order('synced_at', { ascending: false }).limit(1),
  ]);
  for (const r of [days, weather, fill]) if (r.error) throw new Error(r.error.message);
  return {
    days: (days.data ?? []) as DayCrew[],
    weather: (weather.data ?? []) as Weather[],
    fill: (fill.data ?? []).map(f => ({ ...f, value: n(f.value) })) as Fill[],
    goal: { month: n(goal.data?.value?.month_goal) || 567000, daily: n(goal.data?.value?.daily_goal) || 29845 },
    syncedAt: (sync.data?.[0]?.synced_at as string | undefined) ?? null,
  };
}

export async function loadCallbacks(since: string) {
  const supabase = db();
  const r = await supabase.from('callback_list').select('*').gte('day', since).order('day', { ascending: false });
  if (r.error) throw new Error(r.error.message);
  return (r.data ?? []) as Callback[];
}

export async function tagCallback(appointment_id: string, cause: string, note: string) {
  const supabase = db();
  const r = await supabase.from('callback_tags').upsert({ appointment_id, cause, note: note || null, tagged_at: new Date().toISOString() });
  if (r.error) throw new Error(r.error.message);
}
