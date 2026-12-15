// Google review shout-outs + attributable review link (Nathan 2026-12-15), for crews and pest techs.
// Server: migration 20261215000095 (review_credits, review_shoutouts RPC) and edge fn review-link.
import { supabase } from './supabase';

/** A 4-5 star Google review credited to a crew (who = crew label) or a pest tech (who = tech name). */
export type Shoutout = { day: string; kind: 'crew' | 'pest'; who: string; how: 'link' | 'visit' | 'named'; named?: string | null;
  stars: number; first?: string | null; comment?: string | null };
export type Shoutouts = { points: number; rows: Shoutout[] };

export async function loadShoutouts(from: string, to: string): Promise<Shoutouts> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.rpc('review_shoutouts', { p_from: from, p_to: to });
  if (error) throw new Error(error.message);
  return data as Shoutouts;
}

export type ReviewLink = {
  link: string; phone: string | null; first: string | null;
  /** First name the text is signed with (crew lead or pest tech), brand, and crew name (null for pest). */
  sender?: string | null; brand?: string; team?: string | null;
  /** Podium is set up: the app can text it from the company number instead of the lead's phone. */
  podium?: boolean;
};
export async function askReview(appointmentId: string): Promise<ReviewLink> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.functions.invoke('review-link', { body: { appointment_id: appointmentId } });
  if (error) throw new Error(error.message);
  if (data?.error) throw new Error(data.error);
  return data as ReviewLink;
}

/** The text the customer gets. */
/** The text the lead/tech sends from their own phone (Nathan 2026-12-15: from Nelson by name, not "Talent"). */
/** Text the review link from the company's Podium number (the lead's own number is never shown). */
export async function sendReviewPodium(appointmentId: string, phone?: string): Promise<void> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.functions.invoke('review-link', { body: { appointment_id: appointmentId, send: true, phone } });
  if (error) {
    let msg = error.message;
    try { msg = (await (error as { context?: Response }).context?.json())?.error ?? msg; } catch { /* keep msg */ }
    throw new Error(msg);
  }
  if (!data?.sent) throw new Error(data?.error ?? 'Not sent.');
}

export function reviewText(r: Pick<ReviewLink, 'first' | 'link' | 'sender' | 'brand' | 'team'>): string {
  const brand = r.brand ?? 'Talent';
  const me = r.sender ? r.sender : r.team ? `the ${r.team} crew` : 'your Talent team';
  const who = r.team ? 'my crew' : 'me';
  return `Hi${r.first ? ` ${r.first}` : ''}, this is ${me} with ${brand}. Thanks for having us out today! `
    + `If we did a great job, would you leave us a quick Google review? It means a lot to ${who}. ${r.link}`;
}
export const smsHref = (phone: string | null, body: string) => `sms:${phone ?? ''}?&body=${encodeURIComponent(body)}`;

/** "⭐ Fred: “cleaned up like they weren't even there”" (comment trimmed). */
export function shoutText(s: Shoutout, max = 90): string {
  const c = (s.comment ?? '').replace(/\s+/g, ' ').trim();
  const q = c ? `: “${c.length > max ? `${c.slice(0, max).replace(/\s\S*$/, '')}…` : c}”` : '';
  return `${'★'.repeat(s.stars)} review from ${s.first ?? 'a customer'}${q}`;
}

/** The crew game with credited Google reviews attached (last 60 days). If the lookup fails the game works without them. */
export async function withReviews<T extends { today: string }>(d: T): Promise<T & { reviews?: Shoutout[]; review_points?: number }> {
  const from = new Date(`${d.today}T12:00:00Z`); from.setUTCDate(from.getUTCDate() - 60);
  try {
    const s = await loadShoutouts(from.toISOString().slice(0, 10), d.today);
    return { ...d, reviews: s.rows.filter(r => r.kind === 'crew'), review_points: s.points };
  } catch { return d; }
}
