// Follow-up drafts waiting for a rep (Nathan 2026-12-24). The proposal-followups function writes them each morning;
// row-level security shows reps their own and the office everyone's. Sending always starts with a tap here.
import { todayET } from './openProposals';
import { supabase } from './supabase';

export type FollowUp = {
  id: string; proposal_id: string; reason: string; subject: string; body: string; note: string | null; drafted_at: string;
  number: number; total: number; customer: string; phone: string; email: string; rep: string;
};
type Raw = Pick<FollowUp, 'id' | 'proposal_id' | 'reason' | 'subject' | 'body' | 'note' | 'drafted_at'> & {
  proposal: { number: number; total: number | string; follow_up_on: string | null;
    customer: { first_name: string | null; last_name: string | null; phone: string | null; email: string | null } | null; rep: { full_name: string | null } | null };
};

export async function loadFollowUps(): Promise<{ rows: FollowUp[]; offer: string | null }> {
  if (!supabase) return { rows: [], offer: null };
  const [{ data, error }, { data: s }] = await Promise.all([
    supabase.from('proposal_followups')
      .select('id,proposal_id,reason,subject,body,note,drafted_at,proposal:proposals!inner(number,total,follow_up_on,customer:customers(first_name,last_name,phone,email),rep:profiles!proposals_rep_id_fkey(full_name))')
      .eq('status', 'ready').in('proposal.status', ['sent', 'viewed']).order('drafted_at', { ascending: true }),
    supabase.from('app_settings').select('value').eq('key', 'proposal_followups').maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  const v = s?.value as { on?: boolean; offer?: { text?: string; until?: string } | null } | undefined;
  if (!v?.on) return { rows: [], offer: null };
  const today = todayET();
  return {
    offer: v.offer?.text && v.offer.until && v.offer.until >= today ? v.offer.text : null,
    rows: ((data ?? []) as unknown as Raw[]).map(({ proposal: p, ...r }) => ({
      ...r, number: p.number, total: Number(p.total), rep: p.rep?.full_name ?? '',
      customer: `${p.customer?.first_name ?? ''} ${p.customer?.last_name ?? ''}`.trim() || 'Unknown customer',
      phone: p.customer?.phone ?? '', email: p.customer?.email ?? '',
    })),
  };
}

/** For the number on the Open tab. Never throws: a missing count is not worth an error. */
export const countFollowUps = () => loadFollowUps().then(r => r.rows.length).catch(() => 0);

async function call(body: Record<string, unknown>) {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.functions.invoke('proposal-followups', { body });
  if (!error) return data as { to?: string; unsure?: boolean };
  let msg = navigator.onLine ? 'It may not have gone through. Refresh the list before you try again.' : "You're offline. Try again when you have signal.";
  try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) msg = b.error; } catch { /* keep */ }
  throw new Error(msg);
}
export const sendFollowUp = (id: string, m: { subject: string; body: string; to: string }) => call({ action: 'send', id, ...m });
export const skipFollowUp = (id: string) => call({ action: 'skip', id });

async function patch(id: string, v: Record<string, unknown>) {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { error } = await supabase.from('proposals').update(v).eq('id', id);
  if (error) throw new Error(error.message);
}
/** No more drafts for this proposal; the database drops the one that is waiting. */
export const stopFollowUps = (proposalId: string) => patch(proposalId, { followups_off: true });
/** After a reply or a stop: carry on, and only a newer reply pauses it again. */
export const restartFollowUps = (proposalId: string) => patch(proposalId, { followups_off: false, customer_replied_at: null, followups_since: new Date().toISOString() });
