// Nathan's home screen (Nathan 2026-12-16; his login only for now, listed in public.home_users).
// Today's booked revenue, the month's revenue against the goal with a pace marker, and sold work not installed yet (the gas tank).
// Everything comes from public.owner_home(), which returns nothing to logins that aren't listed.
import { supabase } from './supabase';

export type OwnerHome = {
  today: string;
  booked_today: { day: string | null; amount: number; deals: number; items: { customer: string; service: string; amount: number; rep: string | null }[] };
  scheduled_today: { amount: number; jobs: number; done: number };
  month: { start: string; goal: number; done: number; workdays: number; workdays_done: number; last_year: number | null };
  backlog: { amount: number; jobs: number; oldest: string | null; week_goal: number };
  synced_at: string | null;
};

export async function loadOwnerHome(): Promise<OwnerHome> {
  if (!supabase) throw new Error('Not connected');
  const { data, error } = await supabase.rpc('owner_home');
  if (error) throw new Error(error.message);
  return data as OwnerHome;
}

/** Where the month should be by now: the goal spread over the month's workdays (Mon-Fri), today counted as done. */
export const paceGoal = (m: OwnerHome['month']) => (m.workdays > 0 ? (m.goal * Math.min(m.workdays_done, m.workdays)) / m.workdays : 0);

/** Ahead (+) or behind (-) the pace, in dollars. */
export const vsPace = (m: OwnerHome['month']) => m.done - paceGoal(m);

/** Where the month lands at today's daily rate. */
export const projected = (m: OwnerHome['month']) => (m.workdays_done > 0 ? (m.done / m.workdays_done) * m.workdays : 0);

/** Point on a 240-degree dial (from -210 deg to +30 deg, i.e. lower-left round to lower-right) for a share 0..1 (capped at 1.1). */
export function dialPoint(share: number, r: number, cx = 100, cy = 100): [number, number] {
  const s = Math.max(0, Math.min(1.1, share));
  const deg = -210 + 240 * Math.min(s, 1) + (s > 1 ? 240 * (s - 1) * 0.5 : 0);
  const rad = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

/** SVG arc path along the dial from share a to share b. */
export function dialArc(a: number, b: number, r: number, cx = 100, cy = 100): string {
  const [x1, y1] = dialPoint(a, r, cx, cy), [x2, y2] = dialPoint(b, r, cx, cy);
  const large = (Math.min(b, 1) - Math.min(a, 1)) * 240 > 180 ? 1 : 0;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

/** Gas tank level: sold-not-installed $ in weeks of install work at the month's goal pace. Full tank = 4 weeks. */
export const TANK_FULL_WEEKS = 4;
export const tankWeeks = (b: OwnerHome['backlog']) => (b.week_goal > 0 ? b.amount / b.week_goal : 0);
export const tankShare = (b: OwnerHome['backlog']) => Math.max(0, Math.min(1, tankWeeks(b) / TANK_FULL_WEEKS));

export const money = (v: number, short = false) => {
  const n = Number(v || 0);
  if (short && Math.abs(n) >= 1000) return `$${(n / 1000).toFixed(Math.abs(n) >= 100000 ? 0 : 1)}K`;
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
};
