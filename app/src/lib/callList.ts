// Call list (Nathan 2026-12-29): who each rep calls today, and the card game. The server decides who is due, what counts and which cards
// were earned (migration 20261230000310); this file only loads it and works out hands and matchups.
import { supabase } from './supabase';
import type { SyncInfo, Touch } from './newLeads';

export type Card = [rank: number, suit: number];
export type Reason = 'waiting' | 'date' | 'top' | 'opened' | 'old' | 'open' | 'done' | 'checking' | 'claimed' | 'visit' | 'date_later' | 'resting' | 'new';
export type Customer = {
  key: string; customer: string | null; address: string | null; city: string | null; rep: string | null; amount: number | null; proposals: number;
  sent_at: string; sources: string[]; work: string | null; url: string | null; phone: string | null; email: string | null;
  bucket: 'due' | 'checking' | 'done' | 'later'; reason: Reason; why: string; days: number; calls: number; texts: number; emails: number;
  last_try: string | null; last_talk: string | null; talked_today: boolean; callback_on: string | null; callback_note: string | null;
  stop_texts: boolean; note: string | null; claim: 'checking' | 'missing' | null; needs_date: boolean; claimed: boolean; bonus: boolean; alert: 'no_call' | 'date' | null; visit_day: string | null; /** Last text Podium sent by itself, and how many in 30 days. */ auto_at: string | null; auto_who: string | null; auto_month: number; /** A big older job that Corry calls too. */ big: boolean; /** Talent AI is still texting them. */ ai_busy: boolean; /** They answered Talent AI and nobody has called or written since. */ ai_reply: boolean; /** Last call or text by someone other than their rep. */ other_who: string | null; other_at: string | null; other_kind: 'call' | 'text' | null; today: boolean; pos: number | null;
};
export type RepStat = { rep: string; done: number; talks: number; due: number; checking: number; needs_date: number; cells: number; open: number; old: number; points: number; podium_talks: number; last_week: number; cards: Card[]; drawn: ('list' | 'talks')[] };
/** A customer any rep can take: marked lost, or nobody called in time. No phone or address until someone does. `rank` is dollars x chance of closing. */
export type PoolCustomer = { key: string; customer: string | null; city: string | null; amount: number | null; work: string | null; rep: string | null; lost_on: string | null; lost_reason: string | null; mine: boolean;
  /** Still this rep's own customer: they may keep it, for normal points. */ own: boolean; kind: 'lost' | 'old' | 'missed' | 'idle'; due: string | null; sent_on: string; rank: Rank; chance: number; why: string; no_phone: boolean; big?: boolean; ai_busy?: boolean; ai_reply?: boolean; other_who?: string | null; other_at?: string | null; other_kind?: 'call' | 'text' | null };
export type Rank = 'Hot' | 'Warm' | 'Long shot';
export const RANKING: Rank[] = ['Hot', 'Warm', 'Long shot'];
export type CallListData = {
  me: string | null; access: 'all' | 'own'; today: string; per_day: number; too_old_days: number; talk_seconds: number; cell_per_week: number; pool: PoolCustomer[]; pool_rules: { wait_days: number; hold_days: number; max_uncalled: number; times: number; open_idle_days: number; missed_days: number; own_days: number }; ai_text_after: boolean; on: boolean;
  points: { talk: number; visit: number; signed: number }; sync: SyncInfo; reps: RepStat[]; customers: Customer[];
};
export type CallAction = 'talked' | 'talked_cell' | 'no_answer' | 'callback' | 'lost' | 'signed' | 'reopen' | 'top' | 'move' | 'claim';
/** Why a customer was lost. The last three keep them out of the win-back pool (the server checks the words). */
export const LOST_REASONS = ['Price', 'Not right now', 'Went with someone else', 'Decided not to do it', 'Can’t reach them', 'Already had the work done', 'Sold the house', 'Asked us not to contact them'];

/** The last automatic text, so the rep isn't surprised by it on the phone. We keep when and who, not the words. */
export function autoText(c: Pick<Customer, 'auto_at' | 'auto_who' | 'auto_month'>, today: string): string | null {
  if (!c.auto_at) return null;
  const d = new Date(c.auto_at).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  return `Last automatic text: ${d === today ? 'today' : dayText(d)}${c.auto_who === 'Talent AI' ? ' from Talent AI' : ''}.${c.auto_month > 1 ? ` ${c.auto_month} in the last 30 days.` : ''}`;
}
const etDay = (at: string) => new Date(at).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const onDay = (at: string, today: string) => (etDay(at) === today ? 'today' : `on ${dayText(etDay(at))}`);
/** Before calling someone Talent AI wrote to. The text that stops it can be turned off with ai.text_after. */
export function aiNote(c: { ai_busy: boolean; ai_reply: boolean; stop_texts: boolean }, textAfter: boolean): string | null {
  if (!c.ai_busy && !c.ai_reply) return null;
  return `${c.ai_reply ? 'They answered Talent AI. Read the Podium thread first, since it may be a no.' : 'Talent AI is still texting them. Read the Podium thread before you call.'}${c.ai_busy && textAfter && !c.stop_texts ? ' After the call, send a short text from Podium. That stops Talent AI.' : ''}`;
}
/** So two people don't call one customer close together. */
export function otherText(c: Pick<Customer, 'other_who' | 'other_at' | 'other_kind'>, today: string): string | null {
  return c.other_who && c.other_at ? `${c.other_who} ${c.other_kind === 'call' ? 'called' : 'texted'} them ${onDay(c.other_at, today)}.` : null;
}
/** Corry's list of older big jobs, which the reps call too. */
export type BigJob = { key: string; customer: string | null; address: string | null; city: string | null; rep: string | null; amount: number | null; work: string | null; url: string | null; phone: string | null; sent_at: string;
  callback_on: string | null; visit_day: string | null; stop_texts: boolean; note: string | null; ai_busy: boolean; ai_reply: boolean; last_at: string | null; last_who: string | null; last_kind: 'call' | 'text' | null };
export type BigJobs = { today: string; rest_days: number; text_after: boolean; customers: BigJob[] };
/** Why to wait, or null when it is fine to call now. */
export function waitWhy(c: BigJob, today: string, rest: number): string | null {
  if (c.visit_day) return `Visit booked ${dayText(c.visit_day)}`;
  if (c.callback_on && c.callback_on > today) return `Asked for a call ${dayText(c.callback_on)}`;
  const ago = c.last_at && c.last_kind === 'call' ? (Date.parse(`${today}T12:00:00Z`) - Date.parse(`${etDay(c.last_at)}T12:00:00Z`)) / 864e5 : rest;
  return ago < rest ? `${c.last_who} called ${onDay(c.last_at!, today)}. Give them a few days` : null;
}
const dayText = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
/** Who else is working a customer in the shared bucket, so two people don't call the same day. */
export const alsoWorking = (c: PoolCustomer, today: string) => [
  c.big ? 'Corry calls this one too.' : null,
  c.other_who && c.other_at ? otherText({ other_who: c.other_who, other_at: c.other_at, other_kind: c.other_kind ?? null }, today) : null,
  c.ai_reply ? 'They answered Talent AI.' : c.ai_busy ? 'Talent AI is texting them now.' : null].filter(Boolean).join(' ') || null;
/** Why a customer is open to every rep, in one line. */
export function whyOpen(c: PoolCustomer, rules: CallListData['pool_rules']): string {
  const who = c.rep ?? 'No rep';
  if (c.kind === 'lost') return `${who} marked it lost${c.lost_on ? ` ${dayText(c.lost_on)}` : ''}${c.lost_reason ? `: ${c.lost_reason}` : ''}`;
  if (c.kind === 'missed') return `${who} missed the follow-up date${c.due ? `, ${dayText(c.due)}` : ''}`;
  if (c.kind === 'idle') return `No call from ${who} in ${rules.open_idle_days} days`;
  return `${who}’s proposal`;
}

export const RANKS: Record<number, string> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
export const SUITS = ['♠', '♥', '♣', '♦'];
export const HANDS = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];

/** Score of up to five cards: hand type first, then the cards that decide a tie. */
function score(h: Card[]): number[] {
  const v = h.map(c => c[0]).sort((a, b) => b - a), n = new Map<number, number>();
  v.forEach(x => n.set(x, (n.get(x) ?? 0) + 1));
  const g = [...n].map(([rank, count]) => [count, rank]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const five = h.length === 5, flush = five && h.every(c => c[1] === h[0][1]), low = v.join() === '14,5,4,3,2';
  const straight = five && g.length === 5 && (v[0] - v[4] === 4 || low), top = g[0]?.[0] ?? 0, second = g[1]?.[0] ?? 0;
  const type = flush && straight ? 8 : top === 4 ? 7 : top === 3 && second === 2 ? 6 : flush ? 5 : straight ? 4 : top === 3 ? 3 : top === 2 && second === 2 ? 2 : top === 2 ? 1 : 0;
  return [type, ...(straight && low ? [5] : g.map(x => x[1]))];
}
export function compare(a: number[], b: number[]) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? -1) - (b[i] ?? -1); if (d) return d; }
  return 0;
}
/** Best five of a month's cards. `used` = the cards that make the hand. */
export function bestHand(cards: Card[]): { name: string; score: number[]; used: Card[] } {
  if (!cards.length) return { name: 'No cards yet', score: [-1], used: [] };
  let best: { score: number[]; five: Card[] } | null = null;
  const pick = (i: number, five: Card[]) => {
    if (five.length === Math.min(5, cards.length)) { const s = score(five); if (!best || compare(s, best.score) > 0) best = { score: s, five }; return; }
    for (; i < cards.length; i++) pick(i + 1, [...five, cards[i]]);
  };
  pick(0, []);
  const b = best! as { score: number[]; five: Card[] }, type = b.score[0];
  const used = type === 0 ? [] : [4, 5, 6, 8].includes(type) ? b.five : b.five.filter(c => b.five.filter(o => o[0] === c[0]).length > 1);
  return { name: HANDS[type], score: b.score, used };
}

export type Match = { a: RepStat; b: RepStat | null; house: number };
/** This week's pairs: everyone meets everyone before a repeat. With an odd number, one rep plays the house (last week's team average). */
export function matches(reps: RepStat[], today: string): Match[] {
  if (!reps.length) return [];
  const house = Math.round(reps.reduce((s, r) => s + r.last_week, 0) / reps.length);
  const ring: (RepStat | null)[] = reps.length % 2 ? [...reps, null] : [...reps], n = ring.length;
  const week = Math.floor((Date.parse(`${today}T12:00:00Z`) / 864e5 + 3) / 7), turn = week % (n - 1); // weeks start Monday
  const rest = ring.slice(1), order = [ring[0], ...rest.slice(turn), ...rest.slice(0, turn)];
  return Array.from({ length: n / 2 }, (_, i) => [order[i], order[n - 1 - i]] as const)
    .map(([x, y]) => (x ? { a: x, b: y, house } : { a: y!, b: null, house }));
}

/** Tomorrow, in two days, in a week. A weekend moves to Monday, since nobody calls then. */
export function quickDates(today: string): { label: string; day: string }[] {
  const seen = new Set<string>();
  return [1, 2, 7].map(n => {
    const t = new Date(Date.parse(`${today}T12:00:00Z`) + n * 864e5), wd = t.getUTCDay();
    t.setUTCDate(t.getUTCDate() + (wd === 6 ? 2 : wd === 0 ? 1 : 0));
    return { label: t.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' }), day: t.toISOString().slice(0, 10) };
  }).filter(x => !seen.has(x.day) && !!seen.add(x.day));
}

/** Cards a rep has earned today and not drawn yet. The server checks again. */
export function owed(s: RepStat, perDay: number): ('list' | 'talks')[] {
  const out: ('list' | 'talks')[] = [];
  if (s.done > 0 && s.needs_date === 0 && (s.done >= perDay || s.due + s.checking === 0) && !s.drawn.includes('list')) out.push('list');
  if (s.podium_talks >= 2 && !s.drawn.includes('talks')) out.push('talks');
  return out;
}

const first = (s: string | null) => (s ?? '').trim().split(/\s+/)[0] || 'there';
export function textDraft(c: Customer, rep: string | null) {
  return `Hi ${first(c.customer)}, this is ${first(rep)} with Talent. I just tried to call about your proposal. What is a good time to talk today or tomorrow?`;
}
export const phoneText = (p: string) => { const d = p.replace(/\D/g, '').slice(-10); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : p; };
export const SOURCE: Record<string, string> = { app: 'this app', arcsite: 'ArcSite', smarterlaunch: 'SmarterLaunch' };

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const loadCallList = () => rpc<CallListData>('call_list');
export const loadHistory = (key: string) => rpc<Touch[]>('call_list_history', { p_key: key });
export const callAct = (key: string, action: CallAction, day?: string | null, note?: string | null) =>
  rpc<null>('call_list_act', { p_key: key, p_action: action, p_day: day ?? null, p_note: note ?? null });
export const loadBigJobs = () => rpc<BigJobs | null>('call_list_big');
export const drawCard = (reason: 'list' | 'talks') => rpc<Card>('call_list_draw', { p_reason: reason });
/** Whether this login has the Calls tab. False when the list is off or not on the server yet. */
export const hasCallList = () => rpc<string | null>('call_list_access').then(x => !!x, () => false);
