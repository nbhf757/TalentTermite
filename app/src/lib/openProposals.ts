// Open proposals: saved but not signed yet. Reps see their own (row-level security); managers and office see all.
// John's goal: no proposal stays open more than a month.
import type { PaymentMethod } from './proposalDoc';
import { supabase } from './supabase';

export const STALE_DAYS = 30;

export type OpenRow = {
  id: string; number: number; status: string; total: number; brand: string;
  client_ref: string | null; sent_at: string | null; updated_at: string | null;
  customer: string; address: string; rep: string;
  app_draft: Record<string, unknown> | null;
  sign_emailed_at: string | null; view_count: number; last_viewed_at: string | null;
  view_seconds: number; email: string; resend_count: number; last_resent_at: string | null;
  follow_up_on: string | null; follow_up_note: string | null;
  followups_off?: boolean; customer_replied_at?: string | null; last_followup_at?: string | null;
};

export const ageDays = (sentAt: string | null, now = new Date()) =>
  sentAt ? Math.max(0, Math.floor((now.getTime() - new Date(sentAt).getTime()) / 86_400_000)) : 0;

const etTime = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** "45 sec", "6 min", "1 hr 10 min" */
export function duration(seconds: number) {
  if (seconds < 60) return `${seconds} sec`;
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`;
}

/** Has the customer opened the "Review and sign" link, and for how long? (Nathan 2026-12-04, time added 2026-12-18) */
export function viewText(r: Pick<OpenRow, 'sign_emailed_at' | 'view_count' | 'last_viewed_at'> & { view_seconds?: number }) {
  if (r.view_count > 0 && r.last_viewed_at) {
    const time = r.view_seconds ? `, ${duration(r.view_seconds)} total` : '';
    return `Opened ${r.view_count === 1 ? 'once' : `${r.view_count} times`}${time}, last ${etTime(r.last_viewed_at)}`;
  }
  return r.sign_emailed_at ? 'Not opened yet' : '';
}

/** Re-send line: "Re-sent 2 times, last Dec 18, 9:05 AM" */
export function resendText(r: Pick<OpenRow, 'resend_count' | 'last_resent_at'>) {
  if (!r.resend_count || !r.last_resent_at) return '';
  return `Re-sent ${r.resend_count === 1 ? 'once' : `${r.resend_count} times`}, last ${etTime(r.last_resent_at)}`;
}

/** Today's date in Virginia as YYYY-MM-DD. */
export const todayET = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

/** YYYY-MM-DD plus n days. */
export function addDays(ymd: string, n: number) {
  const d = new Date(`${ymd}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 'due' on or after the date, 'later' before it. */
export const followUpState = (on: string | null, today: string) => !on ? null : on <= today ? 'due' : 'later';

export function followUpText(on: string, today: string) {
  const label = new Date(`${on}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
  return on < today ? `Follow up was due ${label}` : on === today ? 'Follow up today' : `Follow up ${label}`;
}

/** Oldest first, with totals for the summary line. */
export function summarize(rows: OpenRow[], now = new Date()) {
  const today = todayET(now);
  // Follow-ups that are due come first; ones set for later wait at the bottom; the rest oldest first.
  const rank = (r: OpenRow) => { const f = followUpState(r.follow_up_on ?? null, today); return f === 'due' ? 0 : f === 'later' ? 2 : 1; };
  const sorted = [...rows].sort((a, b) => rank(a) - rank(b)
    || (rank(a) !== 1 ? (a.follow_up_on ?? '').localeCompare(b.follow_up_on ?? '') : 0)
    || ageDays(b.sent_at, now) - ageDays(a.sent_at, now));
  return {
    rows: sorted,
    count: rows.length,
    due: rows.filter(r => followUpState(r.follow_up_on ?? null, today) === 'due').length,
    value: rows.reduce((s, r) => s + r.total, 0),
    stale: rows.filter(r => ageDays(r.sent_at, now) > STALE_DAYS).length,
  };
}

type Raw = {
  id: string; number: number; status: string; total: number | string; brand: string; client_ref: string | null;
  sent_at: string | null; updated_at: string | null; app_draft: Record<string, unknown> | null;
  sign_emailed_at: string | null; view_count: number | null; last_viewed_at: string | null;
  view_seconds: number | null; resend_count: number | null; last_resent_at: string | null; follow_up_on: string | null; follow_up_note: string | null;
  followups_off: boolean | null; customer_replied_at: string | null; followups: { status: string; acted_at: string | null }[] | null;
  customer: { first_name: string | null; last_name: string | null; address: string | null; city: string | null; email: string | null } | null;
  rep: { full_name: string | null } | null;
};

export async function loadOpenProposals(): Promise<OpenRow[]> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.from('proposals')
    .select('id,number,status,total,brand,client_ref,sent_at,updated_at,app_draft,sign_emailed_at,view_count,last_viewed_at,view_seconds,resend_count,last_resent_at,follow_up_on,follow_up_note,followups_off,customer_replied_at,followups:proposal_followups(status,acted_at),customer:customers(first_name,last_name,address,city,email),rep:profiles!proposals_rep_id_fkey(full_name)')
    .in('status', ['sent', 'viewed']).order('sent_at', { ascending: true }).limit(500);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Raw[]).map(r => ({
    id: r.id, number: r.number, status: r.status, total: Number(r.total), brand: r.brand,
    client_ref: r.client_ref, sent_at: r.sent_at, updated_at: r.updated_at, app_draft: r.app_draft,
    sign_emailed_at: r.sign_emailed_at, view_count: r.view_count ?? 0, last_viewed_at: r.last_viewed_at,
    view_seconds: r.view_seconds ?? 0, email: r.customer?.email ?? '', resend_count: r.resend_count ?? 0, last_resent_at: r.last_resent_at,
    follow_up_on: r.follow_up_on, follow_up_note: r.follow_up_note,
    followups_off: !!r.followups_off, customer_replied_at: r.customer_replied_at,
    last_followup_at: (r.followups ?? []).filter(f => f.status === 'sent' || f.status === 'unsure').map(f => f.acted_at ?? '').sort().pop() || null,
    customer: `${r.customer?.first_name ?? ''} ${r.customer?.last_name ?? ''}`.trim() || 'Unknown customer',
    address: [r.customer?.address, r.customer?.city].filter(Boolean).join(', '),
    rep: r.rep?.full_name ?? '',
  }));
}

export async function markLost(id: string, reason: string) {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { error } = await supabase.from('proposals')
    .update({ status: 'lost', lost_at: new Date().toISOString(), lost_reason: reason.trim() || null }).eq('id', id);
  if (error) throw new Error(error.message);
}

/** Void (Nathan 2026-12-14): for tests and proposals being redone. Kept for history, gone from Open, stats and search;
 *  the customer's signing link stops working. */
export const VOID_REASONS = ['Test', 'Redoing it', 'Duplicate'];
export async function voidProposal(id: string, reason: string) {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { error } = await supabase.from('proposals')
    .update({ status: 'void', voided_at: new Date().toISOString(), void_reason: reason.trim() || null, sign_token_hash: null })
    .eq('id', id).in('status', ['sent', 'viewed']);
  if (error) throw new Error(error.message);
}

/** Re-send the "Review and sign" email (new link, saved PDF). Reps their own; office, managers and admins any. */
export async function resendProposal(id: string, email: string): Promise<string> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.functions.invoke('submit-proposal', { body: { action: 'resend', proposal_id: id, email: email.trim() } });
  if (error) {
    let msg = navigator.onLine ? 'The email did not go out. Try again.' : "You're offline. Re-send when you have signal.";
    try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) msg = b.error; } catch { /* keep */ }
    throw new Error(msg);
  }
  return (data as { to: string }).to;
}

export const MAX_SIGNED_PDF = 10_000_000;
export type OutsideSigned = { file: File; signer: string; signedOn: string; method: PaymentMethod };
const fileB64 = (f: File) => new Promise<string>((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''));
  r.onerror = () => no(new Error('Could not read that file.'));
  r.readAsDataURL(f);
});
/** Signed on paper or in another tool (Authentisign, DocuSign): files the signed PDF and marks it signed (Nathan 2026-12-23). */
export async function recordSigned(id: string, o: OutsideSigned): Promise<string[]> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  if (o.file.size > MAX_SIGNED_PDF) throw new Error('That PDF is over 10 MB. Save a smaller copy and try again.');
  const { data, error } = await supabase.functions.invoke('submit-proposal', { body: {
    action: 'record_signed', proposal_id: id, pdf: await fileB64(o.file), signer: o.signer.trim(), signed_on: o.signedOn, method: o.method } });
  if (error) {
    let msg = navigator.onLine ? 'It may not have saved. Refresh the list before you try again.' : "You're offline. Try again when you have signal.";
    try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) msg = b.error; } catch { /* keep */ }
    throw new Error(msg);
  }
  return (data as { notes?: string[] }).notes ?? [];
}

/** Follow-up date ("call me in 30 days"). Pass null to clear it. */
export async function setFollowUp(id: string, on: string | null, note: string) {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from('proposals').update(on
    ? { follow_up_on: on, follow_up_note: note.trim() || null, follow_up_set_by: u.user?.id ?? null, follow_up_set_at: new Date().toISOString() }
    : { follow_up_on: null, follow_up_note: null, follow_up_set_by: null, follow_up_set_at: null }).eq('id', id);
  if (error) throw new Error(error.message);
}

export type ViewRow = { opened_at: string; seconds: number };
/** Each time the customer opened the link, newest first. */
export async function loadViews(id: string): Promise<ViewRow[]> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.from('proposal_views').select('opened_at,seconds').eq('proposal_id', id).order('opened_at', { ascending: false }).limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []) as ViewRow[];
}
export const viewWhen = etTime;
