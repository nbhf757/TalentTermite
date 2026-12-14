// Materials on the Board (Nathan 2026-12-14): what each scheduled job needs, added up by day and by week.
// The database (board_materials) works it out per job from the app proposal's materials list, or from the FieldRoutes
// job's add-ons run through the price book recipes. Sq ft / ln ft work FieldRoutes books as quantity 1 can't be sized,
// so it is listed as "measure first", never guessed. No costs here.
import { supabase } from './supabase';
import { addDays, weekStart } from './pipeline';

export type MatNeed = { material: string; unit: string; need: number; for_items: string[]; draft: boolean };
export type JobMats = {
  job_key: string; first_day: string; appointment_id: string; crew: string; customer_name: string | null; city: string | null;
  subscription_id: string; source: 'app' | 'fieldroutes'; rows: MatNeed[]; no_recipe: string[]; unsized: string[];
};
export type MatTotal = { material: string; unit: string; need: number; order: number; jobs: number; draft: boolean };

const num = (v: unknown) => Number(v ?? 0) || 0;
const arr = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);

/** Clean one row from the database. */
export function toJobMats(r: Record<string, unknown>): JobMats {
  return {
    job_key: String(r.job_key), first_day: String(r.first_day), appointment_id: String(r.appointment_id), crew: String(r.crew ?? ''),
    customer_name: (r.customer_name as string | null) ?? null, city: (r.city as string | null) ?? null, subscription_id: String(r.subscription_id ?? ''),
    source: r.source === 'app' ? 'app' : 'fieldroutes',
    rows: (Array.isArray(r.rows) ? r.rows : []).map((m: Record<string, unknown>) => ({
      material: String(m.material ?? ''), unit: String(m.unit ?? ''), need: num(m.need), for_items: arr(m.for_items), draft: !!m.draft,
    })).filter(m => m.material && m.need > 0),
    no_recipe: arr(r.no_recipe), unsized: arr(r.unsized),
  };
}

/** A job worth showing: it needs something, or has work we can't size or have no materials for yet. */
export const hasAnything = (j: JobMats) => j.rows.length > 0 || j.unsized.length > 0 || j.no_recipe.length > 0;

/** Adds up materials across jobs, then rounds up to whole units to buy (once, on the total, so partial boxes share). */
export function sumMaterials(jobs: JobMats[]): MatTotal[] {
  const acc = new Map<string, MatTotal & { keys: Set<string> }>();
  for (const j of jobs) for (const m of j.rows) {
    const k = `${m.material}|${m.unit}`;
    const t = acc.get(k) ?? { material: m.material, unit: m.unit, need: 0, order: 0, jobs: 0, draft: false, keys: new Set<string>() };
    t.need += m.need; t.draft = t.draft || m.draft; t.keys.add(j.job_key);
    acc.set(k, t);
  }
  return [...acc.values()].map(({ keys, ...t }) => ({ ...t, need: Math.round(t.need * 100) / 100, order: Math.ceil(Math.round(t.need * 1e4) / 1e4), jobs: keys.size }))
    .sort((a, b) => a.material.localeCompare(b.material));
}

/** Jobs grouped by their first day (a multi-day job's materials are needed when it starts). */
export function byDay(jobs: JobMats[]): { day: string; jobs: JobMats[]; totals: MatTotal[] }[] {
  const days = [...new Set(jobs.map(j => j.first_day))].sort();
  return days.map(day => { const js = jobs.filter(j => j.first_day === day); return { day, jobs: js, totals: sumMaterials(js) }; });
}

/** Jobs grouped by the Monday of their first day's week. */
export function byWeek(jobs: JobMats[]): { monday: string; jobs: JobMats[]; totals: MatTotal[] }[] {
  const weeks = [...new Set(jobs.map(j => weekStart(j.first_day)))].sort();
  return weeks.map(monday => { const js = jobs.filter(j => weekStart(j.first_day) === monday); return { monday, jobs: js, totals: sumMaterials(js) }; });
}

/** Work still to sort out before ordering: lines to measure, and line names with no materials set up (with how many jobs). */
export function gaps(jobs: JobMats[]) {
  const count = (pick: (j: JobMats) => string[]) => {
    const m = new Map<string, number>();
    for (const j of jobs) for (const x of new Set(pick(j))) m.set(x, (m.get(x) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, n]) => ({ name, jobs: n }));
  };
  return { unsized: count(j => j.unsized), noRecipe: count(j => j.no_recipe) };
}

const db = () => { if (!supabase) throw new Error('The app is not connected to the server.'); return supabase; };

/** Scheduled jobs starting between two days (inclusive) and what each needs. */
export async function loadMaterials(from: string, to: string): Promise<JobMats[]> {
  const { data, error } = await db().rpc('board_materials', { d_from: from, d_to: to });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map(toJobMats);
}

/** One job's materials, for the job detail sheet: any of its visit ids, searched over the days those visits fall on. */
export async function loadJobMaterials(visitIds: string[], days: string[]): Promise<JobMats | null> {
  if (!visitIds.length || !days.length) return null;
  const sorted = [...days].sort();
  const list = await loadMaterials(addDays(sorted[0], -1), sorted[sorted.length - 1]);
  return list.find(j => visitIds.includes(j.job_key) || visitIds.includes(j.appointment_id)) ?? null;
}
