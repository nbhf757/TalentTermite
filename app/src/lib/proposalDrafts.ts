// Proposal drafts (Tyler 2026-12-14): save a proposal at any step, e.g. the drawing before the inspection, and
// finish it later from Open. A draft is only the app's state: no number, no PDF, nothing goes to FieldRoutes or the
// customer. Saving ("Save, not signed yet", "Email to customer") or signing the real proposal deletes the draft.
import { supabase } from './supabase';

export type DraftRow = {
  id: string; customer: string; address: string; step: string; rep: string;
  updated_at: string; app_draft: Record<string, unknown>;
};

type Who = { first_name?: string; last_name?: string; address?: string; city?: string };

/** Name and address for the Open list. */
export function draftLabel(c: Who) {
  return {
    customer: [c.first_name, c.last_name].map(s => (s ?? '').trim()).filter(Boolean).join(' '),
    address: [c.address, c.city].map(s => (s ?? '').trim()).filter(Boolean).join(', '),
  };
}

/** A draft needs something to find it by later: the customer's name or address. */
export const canSaveDraft = (c: Who) => { const l = draftLabel(c); return !!(l.customer || l.address); };

/** Has anything changed since the draft was last saved? */
export const draftChanged = (snap: string, savedSnap?: string) => !savedSnap || snap !== savedSnap;

export async function saveProposalDraft(id: string, c: Who, step: string, appDraft: Record<string, unknown>) {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { error } = await supabase.from('proposal_drafts')
    .upsert({ id, ...draftLabel(c), step, app_draft: appDraft, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) throw new Error(error.message);
}

type Raw = { id: string; customer: string; address: string; step: string; updated_at: string; app_draft: Record<string, unknown>; rep: { full_name: string | null } | null };

export async function loadProposalDrafts(): Promise<DraftRow[]> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.from('proposal_drafts')
    .select('id,customer,address,step,updated_at,app_draft,rep:profiles!proposal_drafts_rep_id_fkey(full_name)')
    .order('updated_at', { ascending: false }).limit(200);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Raw[]).map(r => ({
    id: r.id, customer: r.customer || 'No name yet', address: r.address, step: r.step, updated_at: r.updated_at,
    app_draft: r.app_draft, rep: r.rep?.full_name ?? '',
  }));
}

/** Best effort: a draft left behind only clutters the list. */
export async function deleteProposalDraft(id: string) {
  if (!supabase) return;
  const { error } = await supabase.from('proposal_drafts').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
