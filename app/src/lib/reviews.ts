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

export type ReviewLink = { link: string; phone: string | null; first: string | null };
export async function askReview(appointmentId: string): Promise<ReviewLink> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.functions.invoke('review-link', { body: { appointment_id: appointmentId } });
  if (error) throw new Error(error.message);
  if (data?.error) throw new Error(data.error);
  return data as ReviewLink;
}

/** The text the customer gets. */
export function reviewText(first: string | null, link: string, from: string): string {
  return `Hi${first ? ` ${first}` : ''}, thanks for having Talent out today! If we earned it, would you leave us a quick Google review? It means a lot to the guys. ${link} - ${from}`;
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
