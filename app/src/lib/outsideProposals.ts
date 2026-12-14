// Open proposals written outside the app (Nathan 2026-12-14: all open proposals live under Sales, not just the app's).
// A PC1005 task copies open SmarterLaunch and ArcSite proposals into outside_proposals; this reads them. Read-only.
import { supabase } from './supabase';
import { STALE_DAYS } from './openProposals';

export type OutsideRow = {
  source: 'smarterlaunch' | 'arcsite'; external_id: string; customer: string | null; address: string | null; rep: string | null;
  amount: number | null; sent_at: string | null; status: string | null; url: string | null; synced_at: string;
};
export const SOURCE_LABEL: Record<OutsideRow['source'], string> = { smarterlaunch: 'SmarterLaunch', arcsite: 'ArcSite' };

/** Days since it was sent (0 when unknown). */
export const outsideAge = (r: Pick<OutsideRow, 'sent_at'>, now = new Date()) =>
  r.sent_at ? Math.max(0, Math.floor((now.getTime() - new Date(`${r.sent_at}T12:00:00Z`).getTime()) / 86_400_000)) : 0;

/** Oldest first, with a per-source count, total and how many are past the stale line. */
export function summarizeOutside(rows: OutsideRow[], now = new Date()) {
  const sorted = [...rows].sort((a, b) => (a.sent_at ?? '9999').localeCompare(b.sent_at ?? '9999'));
  const by = (src: OutsideRow['source']) => {
    const r = rows.filter(x => x.source === src);
    return { count: r.length, value: r.reduce((s, x) => s + (Number(x.amount) || 0), 0), stale: r.filter(x => outsideAge(x, now) > STALE_DAYS).length };
  };
  const synced = rows.reduce<string | null>((m, r) => (!m || r.synced_at < m ? r.synced_at : m), null);
  return { rows: sorted, smarterlaunch: by('smarterlaunch'), arcsite: by('arcsite'), syncedAt: synced };
}

export async function loadOutsideProposals(): Promise<OutsideRow[]> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.from('outside_proposals').select('source,external_id,customer,address,rep,amount,sent_at,status,url,synced_at');
  if (error) throw new Error(error.message);
  return ((data ?? []) as OutsideRow[]).map(r => ({ ...r, amount: r.amount == null ? null : Number(r.amount) }));
}
