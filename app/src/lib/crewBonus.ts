import { supabase } from './supabase';

/**
 * Crew lead monthly bonus (Nathan 2026-12-16, "Proposed Home Service Plan with Crew Leads"). The server (crew_bonus RPC)
 * does the math; a lead only ever gets their own crew, owners can pick any crew, everyone else is refused.
 */
export type Tier = { pct: number; compliance: number; callback_lt: number; mh_or: number; mh_min?: number };
export type BonusCallback = { day: string; customer?: string; type?: string; status: 'counted' | 'not_counted' | 'waiting' | 'waiting_other'; cause?: string; orig_day?: string };
export type BonusMiss = { day: string; customer?: string; gps_in?: string; fr_in?: string; gps_out?: string; fr_out?: string };
export type BonusData = {
  crew: string; month: string; through: string; today: string; boss: boolean; crews?: string[];
  rules: { lead_production_pct: number; checkin_tolerance_min: number; hours_cap_week: number; callback_months: number; tiers: Tier[] };
  production: number; jobs: number; production_bonus: number;
  man_hours: number; man_hours_payroll: number; man_hours_gps: number; crew_days: number; headcount: number;
  hours_per_week: number; per_man_hour: number | null;
  callbacks: number; callbacks_waiting: number; callback_rate: number; callback_list: BonusCallback[];
  compliance: number | null; compliance_ok: number; compliance_graded: number; compliance_no_gps: number; compliance_misses: BonusMiss[];
  tier: Tier | null; next: Tier | null; tier_bonus: number; gps_synced?: string;
  /** Jobs this crew shared with another crew: dollars split by the items each lead tapped (Nathan 2026-12-16). */
  shared_jobs?: SharedJob[];
};
export type SharedJob = { customer?: string; credit: number; untapped: number; ids: string[]; with?: string[] };

/** visit id -> the other crews on that job, for the job card's "tap your items" box. */
export const sharedByVisit = (b: BonusData | null) => new Map((b?.shared_jobs ?? []).flatMap(j => j.ids.map(id => [id, j.with ?? []] as [string, string[]])));

export async function loadBonus(crew?: string, month?: string): Promise<BonusData> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const r = await supabase.rpc('crew_bonus', { p_crew: crew ?? null, p_month: month ?? null });
  if (r.error) throw new Error(r.error.message);
  return r.data as BonusData;
}

export type Check = { key: 'checkin' | 'pace' | 'callbacks'; ok: boolean; label: string; need: string; howTo?: string; outThisMonth?: boolean };

/** Rough jobs left this month: graded jobs per crew day so far x weekdays left after `through`. */
export function jobsLeft(b: BonusData): number | null {
  if (!b.crew_days) return null;
  const end = new Date(`${b.month}T12:00:00Z`); end.setUTCMonth(end.getUTCMonth() + 1); end.setUTCDate(0);
  let days = 0; const d = new Date(`${b.through}T12:00:00Z`);
  for (d.setUTCDate(d.getUTCDate() + 1); d <= end; d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() % 6 !== 0) days++;
  return Math.round((b.compliance_graded + b.compliance_no_gps) / b.crew_days * days);
}

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

/** Bonus $ a tier would pay on the production so far. */
export const tierPay = (b: BonusData, t: Tier) => (b.production * b.rules.lead_production_pct / 100) * t.pct / 100;

/** Where the crew stands against one tier, metric by metric, with what it takes to get there. */
export function checks(b: BonusData, t: Tier): Check[] {
  const cap = b.rules.hours_cap_week ?? 50;
  const out: Check[] = [];

  // Check in / out: ok / graded must reach the tier's %. Perfect jobs from here on: x >= (c*n - ok) / (1 - c).
  const c = t.compliance / 100, n = b.compliance_graded, ok = b.compliance_ok, pct = b.compliance ?? 0;
  const misses = n - ok;
  let howTo: string | undefined; let outThisMonth = false;
  if (pct < t.compliance) {
    if (c >= 1) { outThisMonth = misses > 0; howTo = misses > 0 ? `Needs every job checked in and out on time. ${misses} missed this month, so this tier is out until next month.` : undefined; }
    else {
      const x = Math.ceil((c * n - ok) / (1 - c));
      const left = jobsLeft(b);
      outThisMonth = left != null && x > left;
      howTo = outThisMonth ? `Would take ${x} perfect jobs in a row, about ${left} are left this month. Aim for it next month.`
        : `Check in and out on time on the next ${x} job${x === 1 ? '' : 's'} in a row.`;
    }
  }
  out.push({ key: 'checkin', ok: pct >= t.compliance, label: `Checked in & out on time: ${b.compliance == null ? '–' : `${pct}%`} (${ok} of ${n})`, need: `${t.compliance}%`, howTo, outThisMonth });

  // Pace: under the weekly hours cap OR $/man-hour at the tier's line; the 20% tier also needs its own $/man-hour.
  const mh = b.per_man_hour ?? 0;
  const lowHours = b.hours_per_week < cap;
  const paceOk = (lowHours || mh >= t.mh_or) && (t.mh_min == null || mh >= t.mh_min);
  const line = t.mh_min ?? t.mh_or;
  const more = Math.max(0, line * b.man_hours - b.production);
  out.push({ key: 'pace', ok: paceOk,
    label: `${money(mh)} per man-hour · ${b.hours_per_week} hrs/week per tech`,
    need: t.mh_min != null ? `${money(t.mh_min)}/man-hour` : `under ${cap} hrs/week or ${money(t.mh_or)}/man-hour`,
    howTo: paceOk ? undefined : `${money(more)} more finished work at the same hours gets you to ${money(line)}/man-hour.` });

  // Callbacks: counted / jobs must stay under the line. Most allowed now = the largest k with k / jobs < line.
  const lim = t.callback_lt / 100;
  const allowed = b.jobs > 0 ? Math.ceil(lim * b.jobs) - 1 : 0;
  const cbOk = b.callback_rate < t.callback_lt;
  out.push({ key: 'callbacks', ok: cbOk,
    label: `Callbacks: ${b.callbacks} of ${b.jobs} jobs (${b.callback_rate}%)`,
    need: `under ${t.callback_lt}%`,
    howTo: cbOk ? (b.jobs > 0 ? `You can have ${Math.max(0, allowed - b.callbacks)} more and stay under ${t.callback_lt}% at today's job count.` : undefined)
      : `Over by ${b.callbacks - Math.max(0, allowed)}. More finished jobs bring the rate down.` });
  return out;
}

/** If every callback still waiting on the service manager's review counted, would the crew drop a tier? */
export function waitingRisk(b: BonusData): { rate: number; tier: Tier | null } | null {
  if (!b.callbacks_waiting || !b.jobs) return null;
  const rate = Math.round(1000 * (b.callbacks + b.callbacks_waiting) / b.jobs) / 10;
  const sim = { ...b, callbacks: b.callbacks + b.callbacks_waiting, callback_rate: rate };
  const tier = b.rules.tiers.find(t => checks(sim, t).every(x => x.ok)) ?? null;
  return { rate, tier };
}

/** Weekdays left in the month after `through`. */
function weekdaysLeft(b: BonusData) {
  const end = new Date(`${b.month}T12:00:00Z`); end.setUTCMonth(end.getUTCMonth() + 1); end.setUTCDate(0);
  let n = 0; const d = new Date(`${b.through}T12:00:00Z`);
  for (d.setUTCDate(d.getUTCDate() + 1); d <= end; d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() % 6 !== 0) n++;
  return n;
}

/** The lead's 3% production bonus for the whole month at this month's pace (production per crew day so far). */
export function monthPace(b: BonusData): number {
  const perDay = b.crew_days ? b.production / b.crew_days : 0;
  return (b.production + perDay * weekdaysLeft(b)) * b.rules.lead_production_pct / 100;
}

export type Tip = { icon: string; title: string; why: string };

/**
 * "How to raise your bonus" (Nathan 2026-12-16): plain steps, biggest gap first, with what each tier is worth at this
 * month's pace so the lead sees the dollars.
 */
export function tips(b: BonusData): Tip[] {
  const pace = monthPace(b);
  const worth = (t: Tier) => money(pace * t.pct / 100);
  const target = b.next ?? b.tier;
  const out: Tip[] = [];
  if (!target) return out;
  const cs = checks(b, target);
  const ci = cs.find(c => c.key === 'checkin')!, cb = cs.find(c => c.key === 'callbacks')!, pc = cs.find(c => c.key === 'pace')!;
  if (!ci.ok) out.push({ icon: '📲', title: 'Check in on FieldRoutes when the truck pulls up. Check out before you pull away.',
    why: ci.outThisMonth ? `Missed check-ins are what's holding you back. Every counted job checked in on time next month puts the 15% tier (about ${worth(b.rules.tiers[1])}/month at this pace) in reach.`
      : `${ci.howTo} That unlocks the ${target.pct}% tier, about ${worth(target)} this month.` });
  if (!cb.ok) out.push({ icon: '🔧', title: 'Get it right the first time.', why: `Callbacks are over the ${target.callback_lt}% line. Walk the job before you leave: every item on the ticket done, photos taken.` });
  else if (b.callbacks_waiting > 0) out.push({ icon: '🔧', title: 'Get it right the first time.',
    why: `${b.callbacks_waiting} return visit${b.callbacks_waiting === 1 ? ' is' : 's are'} waiting on review. ${cb.howTo ?? ''} Walk every job before you leave.` });
  else out.push({ icon: '🔧', title: 'Keep callbacks at zero.', why: cb.howTo ?? 'Walk every job before you leave.' });
  if (!pc.ok) out.push({ icon: '⚡', title: 'Finish more work in the same hours.', why: `${pc.howTo} Start on time, keep stops short, and ask the office for work on light days.` });
  else { const top = b.rules.tiers[0]; const mh = b.per_man_hour ?? 0;
    if (top.mh_min && mh < top.mh_min) out.push({ icon: '⚡', title: `Get to ${money(top.mh_min)} per man-hour for the 20% tier.`,
      why: `You're at ${money(mh)}. ${money(Math.max(0, top.mh_min * b.man_hours - b.production))} more finished work at the same hours gets you there. The 20% tier is about ${worth(top)}/month at this pace.` }); }
  return out;
}
