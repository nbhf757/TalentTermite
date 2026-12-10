// "This month so far" (Nathan 2026-12-10, from Heartwood Stringline): proposals written, sold, sold dollars and close rate.
// Reps see their own; admin, manager and office also see each rep. Numbers come from the month_stats() database function.
import { supabase } from './supabase';

export type RepMonth = { rep_id: string; rep_name: string; written: number; sold: number; sold_total: number };

export async function loadMonthStats(): Promise<RepMonth[]> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.rpc('month_stats');
  if (error) throw new Error(error.message);
  return ((data ?? []) as RepMonth[]).map(r => ({ ...r, written: Number(r.written), sold: Number(r.sold), sold_total: Number(r.sold_total) }));
}

/** Close rate as a whole percent, or null with nothing written. */
export const closeRate = (r: Pick<RepMonth, 'written' | 'sold'>) => (r.written > 0 ? Math.round((100 * r.sold) / r.written) : null);

/** Your row and, when you can see others, the team total. */
export function summarizeMonth(rows: RepMonth[], myId: string) {
  const mine = rows.find(r => r.rep_id === myId) ?? { rep_id: myId, rep_name: '', written: 0, sold: 0, sold_total: 0 };
  const team = rows.length > 1 || (rows.length === 1 && rows[0].rep_id !== myId)
    ? rows.reduce((t, r) => ({ ...t, written: t.written + r.written, sold: t.sold + r.sold, sold_total: t.sold_total + r.sold_total }),
      { rep_id: 'team', rep_name: 'Team', written: 0, sold: 0, sold_total: 0 })
    : null;
  return { mine, team, others: rows.filter(r => r.rep_id !== myId) };
}
