// One search box for the whole app (Nathan 2026-12-10, from Heartwood Stringline): saved proposals, WDIs, Help topics and tabs.
// FieldRoutes customers are searched on request (needs signal), through fr-customer-search.
import { supabase } from './supabase';
import type { OpenRow } from './openProposals';
import { loadSavedWdis, type SavedWdi } from './wdiSubmit';

export type FoundProposal = OpenRow & { signed_at: string | null };

type Raw = {
  id: string; number: number; status: string; total: number | string; brand: string; client_ref: string | null;
  sent_at: string | null; signed_at: string | null; updated_at: string | null; app_draft: Record<string, unknown> | null;
  sign_emailed_at: string | null; view_count: number | null; last_viewed_at: string | null;
  view_seconds: number | null; resend_count: number | null; last_resent_at: string | null; follow_up_on: string | null; follow_up_note: string | null;
  customer: { first_name: string | null; last_name: string | null; address: string | null; city: string | null; phone: string | null; email: string | null } | null;
  rep: { full_name: string | null } | null;
};

/** Saved proposals from the last year (reps get their own through row-level security). */
export async function loadProposalsForSearch(): Promise<(FoundProposal & { phone: string })[]> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const since = new Date(Date.now() - 365 * 86_400_000).toISOString();
  const { data, error } = await supabase.from('proposals')
    .select('id,number,status,total,brand,client_ref,sent_at,signed_at,updated_at,app_draft,sign_emailed_at,view_count,last_viewed_at,view_seconds,resend_count,last_resent_at,follow_up_on,follow_up_note,customer:customers(first_name,last_name,address,city,phone,email),rep:profiles!proposals_rep_id_fkey(full_name)')
    .in('status', ['sent', 'viewed', 'signed', 'lost']).gte('created_at', since).order('number', { ascending: false }).limit(1000);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Raw[]).map(r => ({
    id: r.id, number: r.number, status: r.status, total: Number(r.total), brand: r.brand, client_ref: r.client_ref,
    sent_at: r.sent_at, signed_at: r.signed_at, updated_at: r.updated_at, app_draft: r.app_draft,
    sign_emailed_at: r.sign_emailed_at, view_count: r.view_count ?? 0, last_viewed_at: r.last_viewed_at,
    view_seconds: r.view_seconds ?? 0, email: r.customer?.email ?? '', resend_count: r.resend_count ?? 0, last_resent_at: r.last_resent_at,
    follow_up_on: r.follow_up_on, follow_up_note: r.follow_up_note,
    customer: `${r.customer?.first_name ?? ''} ${r.customer?.last_name ?? ''}`.trim() || 'Unknown customer',
    address: [r.customer?.address, r.customer?.city].filter(Boolean).join(', '),
    phone: r.customer?.phone ?? '', rep: r.rep?.full_name ?? '',
  }));
}

export const loadWdisForSearch = () => loadSavedWdis(500).catch(() => [] as SavedWdi[]);

/** True when every word typed is in one of the fields. Digits-only words also match phone numbers written any way. */
export function matches(fields: (string | number | null | undefined)[], q: string) {
  const words = q.toLowerCase().replace(/#/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return false;
  const hay = fields.map(f => String(f ?? '').toLowerCase()).join(' | ');
  const digits = hay.replace(/\D/g, '');
  const isPhone = (w: string) => /^[\d()+.-]+$/.test(w) && w.replace(/\D/g, '').length >= 4;
  return words.every(w => hay.includes(w) || (isPhone(w) && digits.includes(w.replace(/\D/g, ''))));
}

export const proposalFields = (r: FoundProposal & { phone?: string }) => [r.number, r.customer, r.address, r.rep, r.phone];
export const wdiFields = (r: SavedWdi) => [r.number, r.customers?.first_name, r.customers?.last_name, r.customers?.address, r.customers?.city, r.agent_name, r.inspector_name];

export const proposalState = (r: Pick<FoundProposal, 'status'>) =>
  r.status === 'signed' ? 'Signed' : r.status === 'lost' ? 'Lost' : 'Open, not signed';
