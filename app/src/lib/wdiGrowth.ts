// Real estate growth on the WDIs tab (Nathan 2026-12-14). Read-only copy of FieldRoutes made nightly by sales-sync:
//  - WDIs = completed WDI (TMR) inspections, every TMR type except 14 TMR Services (a follow-up treatment);
//  - agent = the customer's FieldRoutes agent tag (customer flag), office tags like "Client: Buyer" or "Condo" left out;
//  - new agent = the agent's first WDI with us in 12 months (brand new or back after 12+ months), same as the Monday new-agents email;
//  - specials = TMR Corry Special (1498) and Artie Special (1496).
// The numbers come from public.wdi_growth() as one JSON payload.
import { supabase } from './supabase';

export type GrowthMonth = { month: string; wdis: number; specials: number; untagged: number; agents: number; new_agents: number };
export type GrowthAgent = { flag_id: string; agent: string; brokerage: string | null; last_12: number; prior_12: number; ytd: number; ly_ytd: number; first_12: string | null; last_wdi: string };
export type Growth = {
  today: string; data_from: string | null; months: GrowthMonth[];
  agents_12: number; agents_prior_12: number; repeat_12: number; repeat_prior_12: number;
  top: GrowthAgent[]; lost: GrowthAgent[]; flags_checked_through: string | null;
};

export async function loadGrowth(): Promise<Growth> {
  if (!supabase) throw new Error('Not connected');
  const { data, error } = await supabase.rpc('wdi_growth');
  if (error) throw new Error(error.message);
  return data as Growth;
}

/** Percent change, rounded; null when there is nothing to compare against. */
export const change = (now: number, before: number): number | null => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

/** Same day of the month a year earlier, so this month's partial count is compared fairly. */
const dayOfMonth = (today: string) => Number(today.slice(8, 10));

/**
 * Year to date vs the same days last year. The current month's last-year count is pro-rated by day of month,
 * because the payload has last year's months as whole months.
 */
export function ytd(g: Growth, key: keyof Omit<GrowthMonth, 'month'>) {
  const y = Number(g.today.slice(0, 4)); const m = Number(g.today.slice(5, 7));
  const byMonth = new Map(g.months.map(x => [x.month, x]));
  let now = 0; let before = 0;
  for (let i = 1; i <= m; i++) {
    const mm = String(i).padStart(2, '0');
    now += byMonth.get(`${y}-${mm}`)?.[key] ?? 0;
    const ly = byMonth.get(`${y - 1}-${mm}`)?.[key] ?? 0;
    if (i < m) before += ly;
    else { const daysIn = new Date(Date.UTC(y - 1, i, 0)).getUTCDate(); before += Math.round((ly * Math.min(dayOfMonth(g.today), daysIn)) / daysIn); }
  }
  return { now, before, pct: change(now, before) };
}

/** This year's months next to the same month last year (only months that have started). */
export function monthPairs(g: Growth) {
  const y = Number(g.today.slice(0, 4)); const m = Number(g.today.slice(5, 7));
  const byMonth = new Map(g.months.map(x => [x.month, x]));
  const empty = (month: string): GrowthMonth => ({ month, wdis: 0, specials: 0, untagged: 0, agents: 0, new_agents: 0 });
  return Array.from({ length: 12 }, (_, i) => {
    const mm = String(i + 1).padStart(2, '0');
    return { mm, started: i + 1 <= m, partial: i + 1 === m, cur: byMonth.get(`${y}-${mm}`) ?? empty(`${y}-${mm}`), ly: byMonth.get(`${y - 1}-${mm}`) ?? empty(`${y - 1}-${mm}`) };
  });
}

// Agent recruitment (Nathan 2026-12-14): agents brought in through a recruiter's first-time "special" WDI type
// (TMR- Corry Special 1498, TMR- Artie Special 1496; public.wdi_recruiters maps type -> recruiter).
export type RecruitAgent = { flag_id: string; agent: string; brokerage: string | null; first_special: string; specials: number;
  wdis_since: number; regular_since: number; before_12: number; last_wdi: string; revenue: number; jobs: number;
  sold_wdis: number; quoted: number; quotes: number; quoted_wdis: number };
export type Recruiter = { recruiter: string; type_id: string; specials: number; revenue: number; jobs: number;
  wdis: number; sold_wdis: number; quoted: number; quotes: number; quoted_wdis: number; returned: number; agents: RecruitAgent[];
  untagged: { day: string; customer_id: string; name: string | null; address: string | null; city: string | null }[] };
export type Recruitment = { recruiters: Recruiter[]; flags_checked_through: string | null; quotes_synced_through: string | null };

export async function loadRecruitment(): Promise<Recruitment> {
  if (!supabase) throw new Error('Not connected');
  const { data, error } = await supabase.rpc('wdi_recruitment');
  if (error) throw new Error(error.message);
  return data as Recruitment;
}

/** Recruiters Nathan asked to see even before FieldRoutes has a special type for them. */
export const EXPECTED_RECRUITERS = ['Corry Scott', 'Jared Creech'];

/** Agents who sent a regular (non-special) WDI after their first special = the ones who stuck. */
export const converted = (r: Recruiter) => r.agents.filter(a => a.regular_since > 0).length;

/** Whole-number percent, or null when there is nothing to divide by. */
export const pctOf = (part: number, whole: number): number | null => (whole > 0 ? Math.round((Number(part) / Number(whole)) * 100) : null);
