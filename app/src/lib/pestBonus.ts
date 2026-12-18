// Pest tech weekly production bonus (Nathan 2026-12-16, from his "Pest Tech Production / HR Bonus" tracker).
// bonus = 19% of the week's production - regular wages (hours x $20, 1.5x past 40); below zero = no bonus.
// The Goldilocks gauge: production per hour has a sweet spot. Too low = pick up the pace; too high = likely rushing.
// Server: pest_bonus RPC (migration 140). A tech sees only their own; Mike Lemley and the owners see every tech.
import { supabase } from './supabase';

export type BonusRules = { pct: number; rate: number; ot_after: number; ot_mult: number; target: number; low: number; high: number; rush: number };
export type BonusRow = { tech: string; week: string; current: boolean; production: number; hours: number; hours_src: 'payroll' | 'estimate';
  days: number; per_hour: number | null; wages: number; cap: number; bonus: number; short: number; goal_hours: number; on_bonus: boolean;
  /** Shown for the $/hr gauge only, no bonus (Mike Lemley, Nathan 2026-12-17) */
  speed_only?: boolean };
export type Bonus = { week: string; today: string; all: boolean; rules: BonusRules; rows: BonusRow[] };

export async function loadBonus(asTech?: string): Promise<Bonus> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.rpc('pest_bonus', asTech ? { p_as: asTech } : {});
  if (error) throw new Error(error.message);
  return data as Bonus;
}

/** Way-too-slow line: mirrors the rushing line around the sweet spot (Nathan 2026-12-16: "even on both sides, red on both"). */
export const slowLine = (r: BonusRules) => r.low - (r.rush - r.high);
export type Zone = { key: 'none' | 'crawl' | 'slow' | 'sweet' | 'fast' | 'rush'; label: string; tip: string; color: string };
/** Where a $/hr falls in the Goldilocks band. */
export function zoneFor(perHour: number | null | undefined, r: BonusRules): Zone {
  if (perHour == null) return { key: 'none', label: 'No stops yet', tip: 'Your first finished stop starts the gauge.', color: '#9ca3af' };
  if (perHour < slowLine(r)) return { key: 'crawl', label: 'Way too slow', color: '#dc2626',
    tip: `Under $${slowLine(r)}/hr. Too much time between or at stops; talk to Mike about your route.` };
  if (perHour < r.low) return { key: 'slow', label: 'Pick up the pace', color: '#f59e0b',
    tip: `Under $${r.low}/hr. Tighter routing and less time between stops moves you into the sweet spot.` };
  if (perHour <= r.high) return { key: 'sweet', label: 'In the sweet spot', color: '#6aa121',
    tip: `$${r.low}-$${r.high}/hr is right where a stop done well lands. Keep it here.` };
  if (perHour <= r.rush) return { key: 'fast', label: 'On the fast side', color: '#f59e0b',
    tip: `Over $${r.high}/hr. Fine if your stops are on target; make sure each home gets its full time.` };
  return { key: 'rush', label: 'Slow down, likely rushing', color: '#dc2626',
    tip: `Over $${r.rush}/hr usually means stops are getting cut short. Give each home the time FieldRoutes allots.` };
}

/** The gauge is symmetric: red | yellow | green | yellow | red, the sweet spot centered, 30 past each red line. */
export function gaugeScale(r: BonusRules) {
  const crawl = slowLine(r), lo = crawl - 30, hi = r.rush + 30;
  const p = (v: number) => ((v - lo) / (hi - lo)) * 100;
  return { lo, hi, crawlEnd: p(crawl), slowEnd: p(r.low), sweetEnd: p(r.high), fastEnd: p(r.rush) };
}
/** Bubble position on the level gauge, 2-98%. */
export function gaugePos(perHour: number | null | undefined, r: BonusRules): number {
  if (perHour == null) return 50;
  const { lo, hi } = gaugeScale(r);
  return Math.max(2, Math.min(98, ((perHour - lo) / (hi - lo)) * 100));
}

/** The tracker's math, in words, for the card. */
export function bonusLines(b: BonusRow, r: BonusRules): string[] {
  const m = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
  const ot = b.hours > r.ot_after ? ` (${(b.hours - r.ot_after).toFixed(1)} h overtime at ${r.ot_mult}x)` : '';
  return [
    `${r.pct}% of ${m(b.production)} production = ${m(b.cap)}`,
    `minus wages: ${b.hours} h x $${r.rate}${ot} = ${m(b.wages)}`,
    b.bonus > 0 ? `= ${m(b.bonus)} bonus` : `= no bonus yet (${m(-b.short)} short)`,
  ];
}
