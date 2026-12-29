// Service manager view (Nathan 2026-12-15, for Ian Shiner): getting crews and pest techs out the door and on time,
// callback root causes, and crew material use. Read-only rollup from the service_view RPC (truck GPS, the FieldRoutes
// schedule copy, callback tags, crew material logs). Material dollars come back only for admins.
import { supabase } from './supabase';

export type Door = { day: string; who: string; kind: 'crew' | 'pest'; appts: number; left_at?: string; first_arrive?: string; has_gps: boolean };
export type WindowStat = { who: string; kind: 'crew' | 'pest'; kept: number; missed: number; no_gps: number };
export type LateVisit = { id: string; day: string; who: string; kind: string; customer: string | null; address: string | null; window: string; arrive: string; late_min: number };
export type ServiceCallback = {
  id: string; day: string; type: string; tech?: string; ran_by?: string; customer?: string; address?: string; notes?: string;
  cause?: string; note?: string; owner?: string; owner_day?: string; owner_how?: string; orig_type?: string;
  /** Claude's suggested cause from the FieldRoutes notes and CompanyCam photos (not a tag until a person accepts it). */
  suggested?: string; suggested_conf?: 'high' | 'med' | 'low'; suggested_why?: string;
  /** What was being fixed (fixed list in callback-causes/rules.ts), so the same repair coming back can be counted. */
  issue?: string;
};
export type MatUsed = { crew: string; material: string; unit: string | null; qty: number; cost?: number; uncosted: boolean; visits: number; planned?: number };
export type ServiceData = {
  from: string; to: string; today: string; admin: boolean; materials_since: string;
  rules: { ontime_target: string; ontime_grace: number; late_after_window_min: number; leave_by?: string };
  gps_synced: string | null;
  doors: Door[]; windows: WindowStat[]; late: LateVisit[]; callbacks: ServiceCallback[];
  jobs_done: Record<string, number>;
  /** Set when this login sees only some crews (Ian: Vanguard and Damage Control, Nathan 2026-12-16); pest techs are left out. */
  crews_only?: string[];
  materials: {
    by_crew: { crew: string; done: number; logged: number }[];
    unlogged: { id: string; day: string; crew: string; customer: string | null; type: string }[];
    used: MatUsed[];
    planned_only: { crew: string; material: string; unit: string | null; planned: number }[];
  };
};

export async function loadService(from: string, to: string): Promise<ServiceData> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.rpc('service_view', { p_from: from, p_to: to });
  if (error) throw new Error(error.message);
  return data as ServiceData;
}

/** Minutes since midnight for "HH:MM". */
export const mins = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
/** "08:30" -> "8:30a", "13:05" -> "1:05p". */
export function clock(t?: string | null): string {
  if (!t) return '–';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}${h < 12 ? 'a' : 'p'}`;
}

/** Arrival alone: at the first job by the target is ok, within the grace is "close", later is late. */
export function arrivalGrade(first: string | undefined, target: string, grace: number): 'ok' | 'close' | 'late' | 'none' {
  if (!first) return 'none';
  const d = mins(first) - mins(target);
  return d <= 0 ? 'ok' : d <= grace ? 'close' : 'late';
}

export type Grade = 'ok' | 'close' | 'late' | 'none';
/** The day's on-time grade (Nathan 2026-12-16): crews must be out of the shop by leave_by (8:00) AND at the first job
 *  by the target (9:00). Both met = ok, one met = close, neither = late. Pest techs leave from home, so they (and any
 *  day with no leave time) are graded on the arrival alone. */
export function dayGrade(c: Pick<Door, 'left_at' | 'first_arrive' | 'kind'>, r: ServiceData['rules']): Grade {
  const a = arrivalGrade(c.first_arrive, r.ontime_target, r.ontime_grace);
  if (a === 'none') return 'none';
  const l = leftGrade(c, r);
  if (l == null) return a;
  const arrived = a !== 'late';
  return arrived && l ? 'ok' : arrived || l ? 'close' : 'late';
}
/** true/false when the crew's leave time is graded, null when it isn't (pest tech, no leave rule, no GPS stop). */
export function leftGrade(c: Pick<Door, 'left_at' | 'kind'>, r: ServiceData['rules']): boolean | null {
  return c.kind === 'crew' && r.leave_by && c.left_at ? mins(c.left_at) <= mins(r.leave_by) : null;
}

/** Weekdays from..to (inclusive), as YYYY-MM-DD. */
export function weekdays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = new Date(`${from}T12:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() % 6 !== 0) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

export type DoorRow = { who: string; kind: 'crew' | 'pest'; cells: Record<string, Door>; onTime: number; graded: number; avgLeave: number | null; avgFirst: number | null; avgDrive: number | null };

/** One row per crew or tech with their days, plus on-time count and average leave / first-job / drive times (minutes). */
export function doorRows(d: ServiceData): DoorRow[] {
  const by = new Map<string, DoorRow>();
  for (const x of d.doors) {
    const r = by.get(x.who) ?? { who: x.who, kind: x.kind, cells: {}, onTime: 0, graded: 0, avgLeave: null, avgFirst: null, avgDrive: null };
    r.cells[x.day] = x;
    by.set(x.who, r);
  }
  const avg = (a: number[]) => a.length ? Math.round(a.reduce((s, v) => s + v, 0) / a.length) : null;
  for (const r of by.values()) {
    const days = Object.values(r.cells).filter(c => c.day < d.today || c.first_arrive);
    const grades = days.map(c => dayGrade(c, d.rules)).filter(g => g !== 'none');
    r.graded = grades.length;
    r.onTime = grades.filter(g => g === 'ok').length;
    r.avgLeave = avg(days.filter(c => c.left_at).map(c => mins(c.left_at!)));
    r.avgFirst = avg(days.filter(c => c.first_arrive).map(c => mins(c.first_arrive!)));
    r.avgDrive = avg(days.filter(c => c.left_at && c.first_arrive && mins(c.first_arrive) >= mins(c.left_at)).map(c => mins(c.first_arrive!) - mins(c.left_at!)));
  }
  const order = (k: string) => (k === 'crew' ? 0 : 1);
  return [...by.values()].sort((a, b) => order(a.kind) - order(b.kind) || a.who.localeCompare(b.who));
}

/** "530" minutes -> "8:50a". */
export const fromMins = (m: number | null) => (m == null ? '–' : clock(`${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`));

/** Today's out-the-door status for each crew/tech that has work today. */
export function todayStatus(d: ServiceData) {
  return d.doors.filter(x => x.day === d.today).map(x => ({
    ...x,
    state: x.first_arrive ? dayGrade(x, d.rules) : x.left_at ? 'rolling' as const : 'waiting' as const,
  }));
}

export const SHORT_CAUSE: Record<string, string> = {
  'Workmanship: missed or incomplete work': 'Workmanship',
  'Equipment: dehu, sump or pump failure': 'Equipment',
  'Water event or weather': 'Water / weather',
  'Customer expectations or customer-caused': 'Customer',
  'Material or product problem': 'Material / product',
  'Pest pressure, not our miss': 'Pest pressure',
  Other: 'Other',
};
export const shortCause = (c?: string | null) => (c ? SHORT_CAUSE[c] ?? c : 'Needs a cause');

/** Callback rollup: by cause, by the crew that did the original work, and callbacks per 100 completed jobs. */
export function callbackStats(d: ServiceData) {
  const cbs = d.callbacks;
  const count = (key: (c: ServiceCallback) => string) => {
    const m: Record<string, number> = {};
    for (const c of cbs) m[key(c)] = (m[key(c)] ?? 0) + 1;
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  };
  const isPest = (c: ServiceCallback) => c.ran_by === 'Pest';
  const crewJobs = Object.entries(d.jobs_done).filter(([k]) => k !== 'Pest').reduce((s, [, v]) => s + v, 0);
  const pestJobs = d.jobs_done.Pest ?? 0;
  const per100 = (n: number, jobs: number) => (jobs > 0 ? Math.round((n / jobs) * 1000) / 10 : null);
  const crewCb = cbs.filter(c => !isPest(c)).length, pestCb = cbs.filter(isPest).length;
  return {
    total: cbs.length,
    untagged: cbs.filter(c => !c.cause).length,
    byCause: count(c => shortCause(c.cause)),
    /** Untagged callbacks by Claude's suggested cause, so Ian sees the likely picture before confirming. */
    bySuggested: Object.entries(cbs.filter(c => !c.cause && c.suggested).reduce<Record<string, number>>((m, c) => {
      const k = shortCause(c.suggested); m[k] = (m[k] ?? 0) + 1; return m;
    }, {})).sort((a, b) => b[1] - a[1]),
    toAccept: cbs.filter(c => !c.cause && c.suggested && c.suggested_conf === 'high'),
    byOwner: count(c => (isPest(c) ? 'Pest techs' : c.owner ?? 'Unknown')),
    byOrigType: count(c => c.orig_type ?? 'Unknown'),
    crew: { callbacks: crewCb, jobs: crewJobs, per100: per100(crewCb, crewJobs) },
    pest: { callbacks: pestCb, jobs: pestJobs, per100: per100(pestCb, pestJobs) },
  };
}

export type Repeat = { issue: string; total: number; confirmed: number; crews: [string, number][] };
/** What keeps coming back (Nathan 2026-12-24): the same kind of repair on 2 or more callbacks that were ours to get right
 *  (workmanship, equipment or material), split by the crew that did the original job. A person's cause wins over the suggestion. */
export function repeatIssues(d: ServiceData): Repeat[] {
  const m = new Map<string, { total: number; confirmed: number; crews: Record<string, number> }>();
  for (const c of d.callbacks) {
    const cause = c.cause ?? c.suggested;
    if (!c.issue || c.issue === 'Something else' || !cause || !/^(Workmanship|Equipment|Material)/.test(cause)) continue;
    const x = m.get(c.issue) ?? { total: 0, confirmed: 0, crews: {} };
    const who = c.ran_by === 'Pest' ? 'Pest techs' : c.owner ?? 'Unknown';
    x.total++; if (c.cause) x.confirmed++;
    x.crews[who] = (x.crews[who] ?? 0) + 1;
    m.set(c.issue, x);
  }
  return [...m].filter(([, x]) => x.total >= 2).sort((a, b) => b[1].total - a[1].total)
    .map(([issue, x]) => ({ issue, total: x.total, confirmed: x.confirmed, crews: Object.entries(x.crews).sort((a, b) => b[1] - a[1]) }));
}

/** Logging rate per crew and overall (visits with a materials log / finished crew visits since logging started). */
export function materialLogging(d: ServiceData) {
  const done = d.materials.by_crew.reduce((s, c) => s + c.done, 0);
  const logged = d.materials.by_crew.reduce((s, c) => s + c.logged, 0);
  return { done, logged, pct: done ? Math.round((logged / done) * 100) : null };
}

/** Used vs plan, per material across crews: over plan first. */
export function materialTotals(d: ServiceData) {
  const m = new Map<string, { material: string; unit: string | null; qty: number; planned: number; cost: number | null; uncosted: boolean; crews: Set<string> }>();
  const add = (material: string, unit: string | null, crew: string, qty: number, planned: number, cost: number | undefined, uncosted: boolean) => {
    const k = `${material}|${unit ?? ''}`;
    const r = m.get(k) ?? { material, unit, qty: 0, planned: 0, cost: null, uncosted, crews: new Set<string>() };
    r.qty += qty; r.planned += planned; if (cost != null) r.cost = (r.cost ?? 0) + cost; r.crews.add(crew);
    m.set(k, r);
  };
  for (const u of d.materials.used) add(u.material, u.unit, u.crew, Number(u.qty) || 0, Number(u.planned) || 0, u.cost, u.uncosted);
  for (const p of d.materials.planned_only) add(p.material, p.unit, p.crew, 0, Number(p.planned) || 0, undefined, false);
  return [...m.values()].map(r => ({ ...r, crews: [...r.crews], diff: r.qty - r.planned }))
    .sort((a, b) => Number(b.uncosted) - Number(a.uncosted) || b.diff - a.diff || a.material.localeCompare(b.material));
}

/** Date ranges for the picker. */
export function ranges(today: string) {
  const d = new Date(`${today}T12:00:00Z`);
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  const monday = new Date(d); monday.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  const lastMon = new Date(monday); lastMon.setUTCDate(monday.getUTCDate() - 7);
  const lastFri = new Date(monday); lastFri.setUTCDate(monday.getUTCDate() - 3);
  const thirty = new Date(d); thirty.setUTCDate(d.getUTCDate() - 29);
  const ninety = new Date(d); ninety.setUTCDate(d.getUTCDate() - 89);
  return {
    week: { label: 'This week', from: iso(monday), to: today },
    last: { label: 'Last week', from: iso(lastMon), to: iso(lastFri) },
    d30: { label: 'Last 30 days', from: iso(thirty), to: today },
    d90: { label: '90 days', from: iso(ninety), to: today },
  };
}

/** What a service manager who isn't an admin (Ian) sees: same data, no material costs (Nathan 2026-12-17 "see it as Ian"). */
export function asManager(d: ServiceData): ServiceData {
  return { ...d, admin: false, materials: { ...d.materials, used: d.materials.used.map(m => ({ ...m, cost: undefined })) } };
}
