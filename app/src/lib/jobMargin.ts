// Job margin by month (Nathan 2026-12-13, modeled on Heartwood FieldView's Job Reporting). ADMIN ONLY.
// Rows come from the pnl_job view: one per FieldRoutes crew job, with revenue (invoice subtotal), GPS labor and known materials.
// A job counts only when labor AND materials are known; everything else is reported as left out, with the reason.
// Materials (Nathan 2026-12-13, "Estimate by job type, flagged"): FieldRoutes invoices carry no usable cost, so a job without a
// hand-added cost or app proposal gets revenue x its work family's % (pnl_material_rates) and is marked estimated everywhere.
import { supabase } from './supabase';

export type JobStatus = 'counted' | 'no_materials' | 'no_labor' | 'no_charge';
export type MarginJob = {
  job_key: string; customer_id: string; customer_name: string | null; address: string | null; city: string | null;
  job_type: string | null; lead: string | null; work: string | null; revenue: number; balance: number | null;
  first_day: string | null; last_day: string | null; month: string | null; visits_billed: number; reservices: number;
  crews: string | null; crew_days: number | null; crew_hours: number | null; person_hours: number | null; labor_cost: number | null;
  materials_source: MaterialsSource | null; material_cost: number | null; other_cost: number; unreviewed_costs: number;
  status: JobStatus; labor_margin: number;
  material_family: string | null; material_family_label: string | null; material_pct: number | null;
  /** crew lead material logs (Nathan 2026-12-15): visits logged, and "something else" items with no price yet */
  crew_logged_visits?: number | null; crew_uncosted_items?: number | null;
  /** sales cost (Nathan 2026-12-15): FieldRoutes seller of the subscription x that rep's commission and base-pay % (with payroll tax) */
  sold_by?: string | null; rep_name?: string | null; commission_cost?: number | null; rep_pay_cost?: number | null;
  sales_source?: SalesSource | null;
};
export type SalesSource = 'rate' | 'no_rate' | 'no_seller';
export type RepRate = { employee_id: string; name: string; commission_pct: number; base_pct: number; payroll_load: number; note: string | null };
/** Commission + rep base pay for one job. */
export function salesOf(j: MarginJob): number { return n(j.commission_cost) + n(j.rep_pay_cost); }
export type MaterialsSource = 'hand' | 'crew' | 'app' | 'none_needed' | 'estimate';

/** A crew log under half the job-type estimate is worth a look (a lead may have logged one day of several). */
export function crewLogLow(j: MarginJob): boolean {
  if (j.materials_source !== 'crew' || j.material_pct == null || !(j.revenue > 0)) return false;
  return (j.material_cost ?? 0) < (j.revenue * j.material_pct) / 100 / 2;
}
export type MaterialRate = { family: string; label: string; sort: number; pct: number; updated_at: string | null };
export type QboMonth = { month: string; supplies_materials: number; total_income: number | null };
export type HandCost = { id: number; job_key: string; kind: 'materials' | 'other'; amount: number; note: string | null; added_at: string; reviewed_at: string | null };

export type PeriodKey = 'this' | 'last' | '3m' | '6m' | '12m' | 'ytd';
export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: 'this', label: 'This month' }, { key: 'last', label: 'Last month' }, { key: '3m', label: 'Last 3 months' },
  { key: '6m', label: 'Last 6 months' }, { key: '12m', label: 'Last 12 months' }, { key: 'ytd', label: 'Year to date' },
];
export const LEFT_OUT_LABEL: Record<Exclude<JobStatus, 'counted'>, string> = {
  no_materials: 'No materials cost yet', no_labor: 'No GPS crew time', no_charge: 'No invoice $ (callbacks, warranty, not billed yet)',
};

const n = (v: unknown) => Number(v ?? 0) || 0;
const monthOf = (iso: string) => iso.slice(0, 7) + '-01';
function addMonths(month: string, k: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + k, 1));
  return d.toISOString().slice(0, 10);
}

/** The first-of-month dates a period covers, ending with the month of `today`. */
export function periodMonths(key: PeriodKey, today: string): string[] {
  const m0 = monthOf(today);
  const back = (k: number) => Array.from({ length: k }, (_, i) => addMonths(m0, i - k + 1));
  if (key === 'this') return [m0];
  if (key === 'last') return [addMonths(m0, -1)];
  if (key === '3m') return back(3);
  if (key === '6m') return back(6);
  if (key === '12m') return back(12);
  return back(Number(m0.slice(5, 7)));
}

export type Summary = {
  jobs: number; revenue: number; materials: number; labor: number; sales: number; commission: number; other: number; margin: number;
  pct: { margin: number | null; materials: number | null; labor: number | null; sales: number | null; other: number | null };
  /** counted jobs whose seller has no rate (crew lead, office, former staff): sales cost $0 */
  noRate: { jobs: number; revenue: number };
  avgJob: number | null; avgMargin: number | null;
  leftOut: { reason: Exclude<JobStatus, 'counted'>; jobs: number; revenue: number; labor: number }[];
  leftOutJobs: number;
  estimated: { jobs: number; materials: number };   // counted jobs whose materials are the family-% estimate
  laborOnly: { jobs: number; revenue: number; labor: number; pct: number | null };   // every billed job with GPS time, materials or not
};

const pctOf = (x: number, rev: number) => (rev > 0 ? Math.round((1000 * x) / rev) / 10 : null);

export function marginOf(j: MarginJob): number {
  return n(j.revenue) - n(j.labor_cost) - n(j.material_cost) - salesOf(j) - n(j.other_cost);
}
export function marginPct(j: MarginJob): number | null { return pctOf(marginOf(j), n(j.revenue)); }

/** FieldView-style totals for the jobs that finished in `months`. Shares are % of revenue of COUNTED jobs only. */
export function summarize(jobs: MarginJob[], months: string[]): Summary {
  const inP = jobs.filter(j => j.month && months.includes(j.month));
  const c = inP.filter(j => j.status === 'counted');
  const revenue = c.reduce((a, j) => a + n(j.revenue), 0);
  const materials = c.reduce((a, j) => a + n(j.material_cost), 0);
  const labor = c.reduce((a, j) => a + n(j.labor_cost), 0);
  const other = c.reduce((a, j) => a + n(j.other_cost), 0);
  const sales = c.reduce((a, j) => a + salesOf(j), 0);
  const commission = c.reduce((a, j) => a + n(j.commission_cost), 0);
  const margin = revenue - materials - labor - sales - other;
  const nr = c.filter(j => j.sales_source && j.sales_source !== 'rate');
  const reasons: Exclude<JobStatus, 'counted'>[] = ['no_materials', 'no_labor', 'no_charge'];
  const leftOut = reasons.map(reason => {
    const r = inP.filter(j => j.status === reason);
    return { reason, jobs: r.length, revenue: r.reduce((a, j) => a + n(j.revenue), 0), labor: r.reduce((a, j) => a + n(j.labor_cost), 0) };
  });
  const lab = inP.filter(j => j.labor_cost != null && n(j.revenue) > 0);
  const lRev = lab.reduce((a, j) => a + n(j.revenue), 0), lLab = lab.reduce((a, j) => a + n(j.labor_cost), 0);
  return {
    jobs: c.length, revenue, materials, labor, sales, commission, other, margin,
    pct: { margin: pctOf(margin, revenue), materials: pctOf(materials, revenue), labor: pctOf(labor, revenue), sales: pctOf(sales, revenue), other: pctOf(other, revenue) },
    noRate: { jobs: nr.length, revenue: nr.reduce((a, j) => a + n(j.revenue), 0) },
    avgJob: c.length ? revenue / c.length : null, avgMargin: c.length ? margin / c.length : null,
    leftOut, leftOutJobs: leftOut.reduce((a, r) => a + r.jobs, 0),
    estimated: {
      jobs: c.filter(j => j.materials_source === 'estimate').length,
      materials: c.filter(j => j.materials_source === 'estimate').reduce((a, j) => a + n(j.material_cost), 0),
    },
    laborOnly: { jobs: lab.length, revenue: lRev, labor: lLab, pct: pctOf(lRev - lLab, lRev) },
  };
}

/** One row per month, newest first, for the months that have any job. */
export function byMonth(jobs: MarginJob[]): { month: string; s: Summary }[] {
  const months = [...new Set(jobs.map(j => j.month).filter((m): m is string => !!m))].sort().reverse();
  return months.map(month => ({ month, s: summarize(jobs, [month]) }));
}

/** Best and worst jobs by margin %. `basis` 'full' = counted jobs only; 'labor' = revenue minus labor, any billed job with GPS time.
 *  Jobs under `minRevenue` are skipped so a $150 add-on does not top the list. */
export function rankJobs(jobs: MarginJob[], months: string[], basis: 'full' | 'labor', count = 10, minRevenue = 500) {
  const pool = jobs.filter(j => j.month && months.includes(j.month) && n(j.revenue) >= minRevenue
    && (basis === 'full' ? j.status === 'counted' : j.labor_cost != null));
  const score = (j: MarginJob) => (basis === 'full' ? marginOf(j) : n(j.revenue) - n(j.labor_cost)) / n(j.revenue);
  const sorted = [...pool].sort((a, b) => score(b) - score(a));
  return { best: sorted.slice(0, count), worst: sorted.slice(-count).reverse(), pool: pool.length, score };
}

/** Jobs to fill in, biggest revenue first: billed, crew time known, materials missing or only estimated. */
export function needsMaterials(jobs: MarginJob[], months: string[]): MarginJob[] {
  return jobs.filter(j => (j.status === 'no_materials' || j.materials_source === 'estimate') && j.month && months.includes(j.month))
    .sort((a, b) => n(b.revenue) - n(a.revenue));
}

/** Monthly check of our materials (estimated + known, counted crew jobs) against QuickBooks Supplies and Materials.
 *  QuickBooks is the whole company (pest chemicals too) and books purchases when bought, not when used, so months swing. */
export function materialsCheck(jobs: MarginJob[], qbo: QboMonth[]) {
  return [...qbo].sort((a, b) => b.month.localeCompare(a.month)).map(q => {
    const c = jobs.filter(j => j.month === q.month && j.status === 'counted');
    const est = c.filter(j => j.materials_source === 'estimate').reduce((a, j) => a + n(j.material_cost), 0);
    const all = c.reduce((a, j) => a + n(j.material_cost), 0);
    const qb = n(q.supplies_materials);
    return { month: q.month, estimated: est, known: all - est, total: all, qbo: qb, share: qb > 0 ? Math.round((1000 * all) / qb) / 10 : null };
  });
}

export async function loadJobs(): Promise<MarginJob[]> {
  if (!supabase) throw new Error('Not connected');
  const out: MarginJob[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('pnl_job').select('*').order('job_key').range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as MarginJob[]));
    if ((data ?? []).length < 1000) break;
  }
  return out.map(j => ({ ...j, revenue: n(j.revenue), labor_margin: n(j.labor_margin), other_cost: n(j.other_cost), unreviewed_costs: n(j.unreviewed_costs),
    commission_cost: n(j.commission_cost), rep_pay_cost: n(j.rep_pay_cost) }));
}

export async function loadMaterialRates(): Promise<MaterialRate[]> {
  if (!supabase) throw new Error('Not connected');
  const { data, error } = await supabase.from('pnl_material_rates').select('family,label,sort,pct,updated_at').order('sort');
  if (error) throw new Error(error.message);
  return (data ?? []).map(r => ({ ...(r as MaterialRate), pct: n((r as MaterialRate).pct) }));
}

export async function saveMaterialRate(family: string, pct: number) {
  if (!supabase) throw new Error('Not connected');
  if (!(pct >= 0 && pct <= 100)) throw new Error('Enter a % from 0 to 100');
  const { error } = await supabase.from('pnl_material_rates').update({ pct, updated_at: new Date().toISOString() }).eq('family', family);
  if (error) throw new Error(error.message);
}

/** Sellers on counted jobs that have no rate yet, biggest revenue first (to add on the Review tab). */
export function sellersWithoutRate(jobs: MarginJob[]): { sold_by: string; name: string | null; jobs: number; revenue: number }[] {
  const m = new Map<string, { sold_by: string; name: string | null; jobs: number; revenue: number }>();
  for (const j of jobs) {
    if (j.status !== 'counted' || j.sales_source !== 'no_rate' || !j.sold_by) continue;
    const r = m.get(j.sold_by) ?? { sold_by: j.sold_by, name: j.rep_name ?? null, jobs: 0, revenue: 0 };
    r.jobs++; r.revenue += n(j.revenue); m.set(j.sold_by, r);
  }
  return [...m.values()].sort((a, b) => b.revenue - a.revenue);
}

export async function loadRepRates(): Promise<RepRate[]> {
  if (!supabase) throw new Error('Not connected');
  const { data, error } = await supabase.from('pnl_rep_rates').select('employee_id,name,commission_pct,base_pct,payroll_load,note').order('name');
  if (error) throw new Error(error.message);
  return (data ?? []).map(r => ({ ...(r as RepRate), commission_pct: n((r as RepRate).commission_pct), base_pct: n((r as RepRate).base_pct), payroll_load: n((r as RepRate).payroll_load) }));
}

/** Insert or change a rep's rates (a seller with no row yet gets one). */
export async function saveRepRate(r: { employee_id: string; name: string; commission_pct: number; base_pct: number }) {
  if (!supabase) throw new Error('Not connected');
  if (!(r.commission_pct >= 0 && r.commission_pct <= 100 && r.base_pct >= 0 && r.base_pct <= 100)) throw new Error('Enter % from 0 to 100');
  const { error } = await supabase.from('pnl_rep_rates').upsert({ ...r, updated_at: new Date().toISOString() }, { onConflict: 'employee_id' });
  if (error) throw new Error(error.message);
}

export async function loadQboMaterials(): Promise<QboMonth[]> {
  if (!supabase) throw new Error('Not connected');
  const { data, error } = await supabase.from('pnl_qbo_materials').select('month,supplies_materials,total_income').order('month');
  if (error) throw new Error(error.message);
  return (data ?? []) as QboMonth[];
}

export async function loadHandCosts(): Promise<HandCost[]> {
  if (!supabase) throw new Error('Not connected');
  const { data, error } = await supabase.from('pnl_job_costs').select('id,job_key,kind,amount,note,added_at,reviewed_at').order('added_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as HandCost[];
}

export async function addHandCost(job_key: string, kind: 'materials' | 'other', amount: number, note: string) {
  if (!supabase) throw new Error('Not connected');
  if (!(amount >= 0)) throw new Error('Enter an amount');
  const { error } = await supabase.from('pnl_job_costs').insert({ job_key, kind, amount, note: note.trim() || null });
  if (error) throw new Error(error.message);
}

export async function markReviewed(id: number, userId: string) {
  if (!supabase) throw new Error('Not connected');
  const { error } = await supabase.from('pnl_job_costs').update({ reviewed_at: new Date().toISOString(), reviewed_by: userId }).eq('id', id);
  if (error) throw new Error(error.message);
}
