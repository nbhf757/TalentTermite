// Pest tech screens (Nathan 2026-12-15). FieldRoutes stays the tech's work app; this adds two things:
//  1. "I saw something": at a stop the tech pops the crawl door or attic hatch (they're trained to look from the entrance),
//     taps what they saw from a short prompt list, adds a photo and sends. The office gets an email and the lead is tracked
//     under Sales > Tech leads (new -> booked -> sold / no sale).
//  2. A scoreboard from FieldRoutes + GPS with no extra taps. The pest lead (Mike Lemley) and the office see every tech;
//     other techs see their own numbers and only their rank against the others. Server: pest_today, pest_scoreboard RPCs.
import { supabase } from './supabase';

export type Spot = 'crawl' | 'attic' | 'outside';
export type Finding = { key: string; label: string; spot: Spot };

/** What to look for, by where the tech is looking. Keys are stored on the lead; labels must match the alert email
 *  (supabase/functions/pest-lead-alert/email.ts). Crawls and attics are where the money is (Nathan 2026-12-15). */
export const FINDINGS: Finding[] = [
  { key: 'standing_water', label: 'Standing water', spot: 'crawl' },
  { key: 'wet_soil', label: 'Wet or muddy soil', spot: 'crawl' },
  { key: 'barrier_torn', label: 'Vapor barrier torn, missing or wet', spot: 'crawl' },
  { key: 'mold', label: 'Fungus on wood', spot: 'crawl' },
  { key: 'wood_rot', label: 'Rotted, sagging or damaged wood', spot: 'crawl' },
  { key: 'insulation_down', label: 'Insulation falling down or wet', spot: 'crawl' },
  { key: 'dehu_off', label: 'Dehumidifier off or not draining', spot: 'crawl' },
  { key: 'musty', label: 'Musty smell / high humidity', spot: 'crawl' },
  { key: 'termites', label: 'Termite signs (tubes, damage)', spot: 'crawl' },
  { key: 'attic_insulation', label: 'Attic insulation thin or matted', spot: 'attic' },
  { key: 'attic_moisture', label: 'Attic moisture, fungus or roof leak stains', spot: 'attic' },
  { key: 'attic_pests', label: 'Rodent or wildlife signs in attic', spot: 'attic' },
  { key: 'yard_water', label: 'Water pooling at the foundation', spot: 'outside' },
  { key: 'gutters', label: 'Gutters or downspouts dumping at the house', spot: 'outside' },
  { key: 'wood_outside', label: 'Rotted trim, siding or deck', spot: 'outside' },
];
export const SPOTS: { key: Spot; label: string; icon: string; tip: string }[] = [
  { key: 'crawl', label: 'Crawl door', icon: '🚪', tip: 'Pop the crawl door and look in with your light.' },
  { key: 'attic', label: 'Attic hatch', icon: '🪜', tip: 'Lift the attic hatch and look from the ladder.' },
  { key: 'outside', label: 'Outside', icon: '🏠', tip: 'Walk the foundation: gutters, grading, wood.' },
];
export const findingsFor = (spot: Spot) => FINDINGS.filter(f => f.spot === spot);
export const findingLabel = (key: string) => FINDINGS.find(f => f.key === key)?.label ?? (key === 'other' ? 'Other' : key);

export type Stop = { id: string; customer_id?: string; customer?: string; address?: string; type?: string; status: number;
  start?: string; done_at?: string; prompt?: boolean; leads?: number;
  /** FieldRoutes "anytime" window: start is a placeholder 8:00 */
  anytime?: boolean };
export type LeadStatus = 'new' | 'booked' | 'sold' | 'no_sale';
export type RecentLead = { id: string; at: string; customer?: string; findings: string[]; status: LeadStatus;
  counts?: boolean; not_counted?: string; earned?: number; sales_credit?: number };
/** Referral pay (Nathan 2026-12-15): $50 for every 5 counted leads; when a lead sells the tech gets a 20% sales credit
 *  of the sold amount and is paid 10% of that credit (a $10,000 sale = $2,000 credit = $200). */
export type PayRules = { set_size: number; set_pay: number; credit_pct: number; commission_pct: number };
export type Pay = { sets: number; set_pay: number; sold: number; sales_credit: number; sold_pay: number; total: number; toward_next: number; set_size: number };
export type Earned = { month: Pay; year: Pay; sent: number; sold: number };
export type Today = { tech: string; day: string; techs: string[]; stops: Stop[]; recent: RecentLead[]; pay?: PayRules; earned?: Earned };

/** "$50 for every 5 new leads, $100 when one sells" */
export const payRuleText = (p?: PayRules) =>
  p ? `$${p.set_pay} for every ${p.set_size} new leads, plus ${p.commission_pct}% of your ${p.credit_pct}% sales credit when one sells` : '';
/** "3 of 5 toward your next $50" */
export const towardNextText = (pay: Pay, rules?: PayRules) =>
  `${pay.toward_next} of ${pay.set_size} toward your next $${rules?.set_pay ?? 50}`;
export const money = (n?: number | null) => `$${Math.round(Number(n ?? 0)).toLocaleString('en-US')}`;

export type Row = {
  tech: string; me?: boolean; of: number;
  rank_per_hour: number; rank_stops: number; rank_followups: number; rank_leads: number;
  /** Time on site accuracy (visible for every tech): GPS minutes vs FieldRoutes allotted, % of GPS-scored visits on target */
  time_pct?: number | null; time_scored?: number | null; time_on?: number | null; time_rushed?: number | null; rank_time?: number;
  // Only on your own row, or every row for the lead and the office:
  routed?: number; done?: number; days?: number; stops_per_day?: number; followups?: number; followup_pct?: number;
  sen_routed?: number; sen_done?: number; leads?: number; leads_sold?: number; hours?: number; gps_days?: number;
  // Only when dollars are shown (lead, office; techs if pest_game.techs_see_dollars):
  revenue?: number; per_hour?: number; leads_sold_amount?: number;
  /** Referral pay earned in the range ($50 sets + $100 sales); own row, or all rows for the lead and the office */
  bonus?: number;
  /** 20% of what their leads sold for in the range; shown for every tech (leaderboard) */
  sales_credit?: number;
};
/** Tolerance (%) in force today, the next tightening step, the goal (% of visits on target) and the rushed line (% of allotted). */
export type TimeRule = { tol: number; next_tol?: number | null; next_from?: string | null; goal: number; rushed_pct: number };
export type Board = { from: string; to: string; today: string; full: boolean; dollars: boolean; me: string | null; rows: Row[]; time_rule?: TimeRule };

/** "Within 50% of the FieldRoutes time (35% from Jan 15). Goal: 80% of visits." */
export function timeRuleText(r?: TimeRule) {
  if (!r) return '';
  const next = r.next_tol && r.next_from
    ? ` (${r.next_tol}% from ${new Date(`${r.next_from}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })})`
    : '';
  return `On target = GPS time on site within ${r.tol}% of the time FieldRoutes allots${next}. Goal: ${r.goal}% of visits. Rushed = under ${r.rushed_pct}% of the allotted time.`;
}

export type Lead = {
  id: string; created_at: string; tech_name: string | null; customer_name: string | null; address: string | null;
  fr_customer_id: string | null; spots: string[]; findings: string[]; note: string | null; photos: string[];
  status: LeadStatus; sold_amount: number | null; office_note: string | null; status_at: string | null;
  alert: { ok?: boolean; note?: string } | null;
  /** Filled in automatically from FieldRoutes and app proposals every 30 minutes (pest_leads_refresh) */
  auto_booked?: string | null; auto_sold?: string | null; status_by?: string | null;
  /** Counts toward the $50 sets? Not when we were already going out, no photo, or the office marked it */
  counts?: boolean | null; not_counted?: string | null; homeowner?: 'told' | 'not_home' | null;
  /** 'crew': a crew lead's upsell lead from a job (Dec 18 2026); crew = which crew */
  source?: 'pest' | 'crew'; crew?: string | null;
};
export const STATUS: { key: LeadStatus; label: string }[] = [
  { key: 'new', label: 'New' }, { key: 'booked', label: 'Inspection booked' }, { key: 'sold', label: 'Sold' }, { key: 'no_sale', label: 'No sale' },
];
export const statusLabel = (s: LeadStatus) => STATUS.find(x => x.key === s)?.label ?? s;

/** "2nd of 6" */
export function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}
export const rankText = (rank: number, of: number) => `${ordinal(rank)} of ${of}`;

/** The stops worth a crawl/attic look today: homes (not commercial), not yet sent a lead, in route order. */
export const promptStops = (stops: Stop[]) => stops.filter(s => s.prompt && !s.leads);

/** Short day name for the stop list. */
export const fmtStart = (t?: string) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}${h < 12 ? 'a' : 'p'}`;
};

/** Week to date (Monday) or month to date, in Eastern days. */
export function boardRange(kind: 'week' | 'month' | 'last_month', today: string): { from: string; to: string } {
  const d = new Date(`${today}T12:00:00Z`);
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  if (kind === 'week') { const m = new Date(d); m.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return { from: iso(m), to: today }; }
  if (kind === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1, 12));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0, 12));
  return { from: iso(first), to: iso(last) };
}

/** Shrink a phone photo to at most `max` px on its long side as JPEG (keeps emails and storage small). */
export async function shrinkPhoto(file: File, max = 1600, quality = 0.8): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Could not read the photo'))), 'image/jpeg', quality));
  } finally { URL.revokeObjectURL(url); }
}

const sb = () => { if (!supabase) throw new Error('The app is not connected to the server.'); return supabase; };

export async function myPestTech(): Promise<{ tech: string; lead: boolean } | null> {
  if (!supabase) return null;
  const { data } = await supabase.rpc('my_pest_tech');
  return (data as { tech: string; lead: boolean } | null) ?? null;
}

export async function loadToday(tech?: string): Promise<Today> {
  const { data, error } = await sb().rpc('pest_today', tech ? { p_tech: tech } : {});
  if (error) throw new Error(error.message);
  return data as Today;
}

/** Matt (Dec 17): a stop finished in FieldRoutes didn't show yet. Ask the server for a fresh pull of today's route
 *  (throttled to once per 2 minutes for everyone), wait a moment, then reload. Falls back to a plain reload. */
export async function refreshToday(tech?: string): Promise<Today> {
  const { data } = await sb().rpc('pest_refresh_today').then(r => r, () => ({ data: null }));
  if ((data as { started?: boolean } | null)?.started) await new Promise(r => setTimeout(r, 12_000));
  return loadToday(tech);
}

/** asTech: office or the lead sees the board exactly as that tech does ("View as tech"). */
/** The tech page shows the board in two places (game on top, More stats at the bottom); share one request. */
const boardInFlight = new Map<string, { at: number; p: Promise<Board> }>();
export function loadBoard(from: string, to: string, asTech?: string): Promise<Board> {
  const key = `${from}|${to}|${asTech ?? ''}`;
  const hit = boardInFlight.get(key);
  if (hit && Date.now() - hit.at < 30_000) return hit.p;
  const p = fetchBoard(from, to, asTech);
  boardInFlight.set(key, { at: Date.now(), p });
  p.catch(() => boardInFlight.delete(key));
  return p;
}
async function fetchBoard(from: string, to: string, asTech?: string): Promise<Board> {
  const { data, error } = asTech
    ? await sb().rpc('pest_scoreboard_as', { p_from: from, p_to: to, p_as: asTech })
    : await sb().rpc('pest_scoreboard', { p_from: from, p_to: to });
  if (error) throw new Error(error.message);
  return data as Board;
}

export type NewLead = { stop?: Stop; customer?: string; address?: string; spots: Spot[]; findings: string[]; note?: string; photos: File[];
  homeowner?: 'told' | 'not_home' };

/** Saves the lead (photos first, to the tech's own folder), then asks the server to email the office.
 *  Returns whether the email went out; the lead is saved either way. */
export async function sendLead(n: NewLead): Promise<{ id: string; emailed: boolean; note?: string }> {
  const db = sb();
  const { data: u } = await db.auth.getUser();
  const uid = u.user?.id;
  if (!uid) throw new Error('Sign in again.');
  const paths: string[] = [];
  for (const f of n.photos.slice(0, 3)) {
    const blob = await shrinkPhoto(f).catch(() => f);
    const path = `${uid}/${Date.now()}-${paths.length + 1}.jpg`;
    const { error } = await db.storage.from('pest-leads').upload(path, blob, { contentType: 'image/jpeg' });
    if (error) throw new Error(`Photo didn't upload: ${error.message}`);
    paths.push(path);
  }
  const { data, error } = await db.from('pest_leads').insert({
    appointment_id: n.stop?.id ?? null, fr_customer_id: n.stop?.customer_id ?? null,
    customer_name: n.stop?.customer ?? n.customer ?? null, address: n.stop?.address ?? n.address ?? null,
    spots: n.spots, findings: n.findings, note: n.note?.trim() || null, photos: paths,
    homeowner: n.homeowner ?? null,
  }).select('id').single();
  if (error) throw new Error(error.message);
  const id = (data as { id: string }).id;
  const { data: r, error: e2 } = await db.functions.invoke('pest-lead-alert', { body: { id } });
  const res = r as { ok?: boolean; note?: string } | null;
  return { id, emailed: !e2 && !!res?.ok, note: e2?.message ?? res?.note };
}

export async function loadLeads(): Promise<Lead[]> {
  const { data, error } = await sb().from('pest_leads').select('*').order('created_at', { ascending: false }).limit(300);
  if (error) throw new Error(error.message);
  return data as Lead[];
}

export async function setLeadStatus(id: string, status: LeadStatus, sold_amount: number | null, office_note: string | null) {
  const db = sb();
  const { data: u } = await db.auth.getUser();
  const { error } = await db.from('pest_leads').update({ status, sold_amount, office_note, status_by: u.user?.id, status_at: new Date().toISOString() }).eq('id', id);
  if (error) throw new Error(error.message);
}

/** Office or the lead tech: mark whether a lead counts toward the $50 sets (a reason is required to take it off). */
export async function setLeadCounts(id: string, counts: boolean, reason?: string) {
  const { error } = await sb().rpc('pest_lead_set_counts', { p_id: id, p_counts: counts, p_reason: reason ?? null });
  if (error) throw new Error(error.message);
}

export async function photoUrls(paths: string[]): Promise<string[]> {
  if (!paths.length) return [];
  const { data } = await sb().storage.from('pest-leads').createSignedUrls(paths, 3600);
  return (data ?? []).map(x => x.signedUrl).filter((x): x is string => !!x);
}

/** Lead funnel for the office: counts by status and sold $. */
/** Lindsey (Dec 17): once the office marks a lead "doesn't count" it's closed: off the New (call them) count and the Open list. */
export const leadClosed = (l: Lead) => l.counts === false && (l.status === 'new' || l.status === 'booked');
export const leadOpen = (l: Lead) => (l.status === 'new' || l.status === 'booked') && !leadClosed(l);
export function leadFunnel(leads: Lead[]) {
  const by = (s: LeadStatus) => leads.filter(l => l.status === s && !leadClosed(l)).length;
  return { total: leads.length, new: by('new'), booked: by('booked'), sold: by('sold'), no_sale: by('no_sale'), closed: leads.filter(leadClosed).length,
    sold_amount: leads.reduce((a, l) => a + (l.status === 'sold' ? Number(l.sold_amount ?? 0) : 0), 0) };
}

// ---- The game (Nathan 2026-12-15: gamify the tech screen around time on site + leads; weekly lead goal 5,
// booked inspection +100, streak multiplier). Server: pest_game RPC (migration 71). Points are bragging rights only.
export type GameRules = { on_target: number; rushed: number; lead: number; booked: number; weekly_leads: number;
  streak_pct: number; challenge_bonus: number; mult: [number, number][] };
export type GameRow = { tech: string; me: boolean; pos: number; of: number; points: number; on_pct: number | null;
  scored: number; on_target: number; rushed: number; leads: number; booked: number; credit: number; streak: number;
  mult: number; challenge_wins: number };
export type GameMine = { on_target: number; on_target_pts: number; rushed: number; rushed_pts: number; leads: number;
  leads_pts: number; booked: number; booked_pts: number; streak_pts: number };
export type GameChallenge = { leads: number; goal_leads: number; scored: number; on_target: number; on_pct: number | null;
  goal_pct: number; bonus: number; ends: string };
export type GameBadges = Record<'first_lead' | 'dialed_in' | 'streak5' | 'eagle_eye' | 'first_sale' | 'week_winner' | 'streak20' | 'credit10k', boolean>;
export type GameEvent = { at: string; kind: 'sold' | 'booked' | 'streak'; tech: string; credit?: number | null; amount?: number | null; what?: string | null };
export type Game = { from: string; to: string; today: string; me: string | null; full: boolean; rules: GameRules; rows: GameRow[];
  mine?: GameMine | null; challenge?: GameChallenge | null; week_days?: { day: string; pct: number | null }[] | null;
  badges?: GameBadges | null; feed: GameEvent[] };

export async function loadGame(from: string, to: string, asTech?: string): Promise<Game> {
  const { data, error } = await sb().rpc('pest_game', { p_from: from, p_to: to, ...(asTech ? { p_as: asTech } : {}) });
  if (error) throw new Error(error.message);
  return data as Game;
}

export const BADGES: { key: keyof GameBadges; icon: string; label: string; sub?: string }[] = [
  { key: 'first_lead', icon: '👀', label: 'First Lead' },
  { key: 'dialed_in', icon: '🎯', label: 'Dialed In', sub: 'week at 90%' },
  { key: 'streak5', icon: '🔥', label: '5-Day Streak' },
  { key: 'eagle_eye', icon: '🦅', label: 'Eagle Eye', sub: '5 leads in a month' },
  { key: 'first_sale', icon: '💰', label: 'First Sale' },
  { key: 'week_winner', icon: '🏆', label: 'Week Winner' },
  { key: 'streak20', icon: '⚡', label: '20-Day Streak' },
  { key: 'credit10k', icon: '💎', label: '$10K Credit' },
];

/** The multiplier for a streak length (rules.mult is [[days, x], ...] biggest first). */
export function multFor(streak: number, rules: GameRules): number {
  const hit = [...rules.mult].sort((a, b) => b[0] - a[0]).find(([d]) => streak >= d);
  return hit ? hit[1] : 1;
}
/** "3 more days to 1.2× points" or null when maxed. */
export function nextMultText(streak: number, rules: GameRules): string | null {
  const next = [...rules.mult].sort((a, b) => a[0] - b[0]).find(([d]) => streak < d);
  if (!next) return null;
  const left = next[0] - streak;
  return `${left} more day${left === 1 ? '' : 's'} at ${rules.streak_pct}%+ for ${next[1]}× points`;
}
/** The line under the leaderboard: how far you are from the person ahead, in stops and leads. */
export function gapText(rows: GameRow[], rules: GameRules): string | null {
  const me = rows.find(r => r.me);
  if (!me) return null;
  if (me.pos === 1) {
    const second = rows.find(r => r.pos === 2 && !r.me);
    return second ? `You're in 1st, ${me.points - second.points} points ahead of ${second.tech.split(' ')[0]}. Keep it up.` : "You're in 1st.";
  }
  const ahead = [...rows].filter(r => r.points > me.points).sort((a, b) => a.points - b.points)[0];
  if (!ahead) return null;
  const gap = ahead.points - me.points;
  const stops = Math.ceil(gap / rules.on_target), leads = Math.ceil(gap / rules.lead);
  return `${gap} points behind ${ahead.tech.split(' ')[0]} = ${stops} more on-target stop${stops === 1 ? '' : 's'} or ${leads} counted lead${leads === 1 ? '' : 's'}.`;
}
export const medal = (pos: number) => (pos === 1 ? '🥇' : pos === 2 ? '🥈' : pos === 3 ? '🥉' : String(pos));
/** One line for the team wins feed. */
export function feedText(e: GameEvent): { icon: string; who: string; rest: string } {
  const who = e.tech.split(' ')[0];
  if (e.kind === 'sold') return { icon: '💰', who: `${who}'s lead sold`, rest: e.amount ? `: ${money(e.amount)} job → ${money(e.credit)} sales credit` : '' };
  if (e.kind === 'booked') return { icon: '📅', who: `${who}'s lead booked`, rest: ' an inspection' };
  return { icon: '🔥', who, rest: ` hit a ${e.amount}-day on-target streak` };
}

/** Coaching lines on the tech's game card (Nathan 2026-12-15: "how do I go into first place and go on multi-day
 *  streaks ... 'To pull into first....' or 'Start your streak by...'"). */
export type Tip = { icon: string; title: string; body: string };
export function firstPlaceTip(rows: GameRow[], rules: GameRules): Tip | null {
  const me = rows.find(r => r.me);
  if (!me) return null;
  const others = rows.filter(r => !r.me);
  if (!others.length) return null;
  const best = Math.max(...others.map(r => r.points));
  if (me.points > best) {
    const next = others.find(r => r.points === best)!;
    return { icon: '🏆', title: "You're in first",
      body: `${next.tech.split(' ')[0]} is ${me.points - best} point${me.points - best === 1 ? '' : 's'} back. Keep your stops on target and keep sending leads to hold it.` };
  }
  const leader = others.find(r => r.points === best)!;
  const gap = best - me.points + 1;
  const n = (per: number) => Math.max(1, Math.ceil(gap / per));
  const stops = n(rules.on_target), leads = n(rules.lead), booked = n(rules.lead + rules.booked);
  return { icon: '🏁', title: 'To pull into first',
    body: `Get ${gap} more point${gap === 1 ? '' : 's'} than ${leader.tech.split(' ')[0]}. That's ${stops} on-target stop${stops === 1 ? '' : 's'} (+${rules.on_target} each), `
      + `or ${leads} lead${leads === 1 ? '' : 's'} (+${rules.lead} each), or ${booked} lead${booked === 1 ? '' : 's'} that book${booked === 1 ? 's' : ''} an inspection (+${rules.lead + rules.booked}). A streak multiplies all of it.` };
}
export function streakTip(streak: number, todayPct: number | null | undefined, rules: GameRules): Tip {
  const goal = rules.streak_pct;
  const today = todayPct != null ? ` Today so far: ${todayPct}%${todayPct >= goal ? ' ✓' : ''}.` : '';
  const how = `${goal}%+ of your stops on target (time on site close to what FieldRoutes gives the stop, not rushed)`;
  const first = [...rules.mult].sort((a, b) => a[0] - b[0])[0];
  if (streak <= 0) return { icon: '🔥', title: 'Start your streak',
    body: `Finish today with ${how}.${first ? ` Do it ${first[0]} workdays in a row and every point counts ${first[1]}×.` : ''} Days off don't break it.${today}` };
  const next = nextMultText(streak, rules);
  return { icon: '🔥', title: `Keep your ${streak}-day streak going`,
    body: `Hit ${how} again today. ${next ? `${next.charAt(0).toUpperCase()}${next.slice(1)}.` : "You're at the top multiplier, keep it there."} Days off don't break it.${today}` };
}

// ---- Tech leads + referral pay dashboard (Nathan 2026-12-18): Lindsey, John and Nathan only (server checks
// sched_settings pest_game.pay_viewers). Owed = all referral pay earned to date minus payouts marked paid.
export type PayRow = { tech: string; sent: number; counted: number; not_counted: number; booked: number;
  sets: number; set_pay: number; sold: number; sales_credit: number; sold_pay: number; earned: number; toward_next: number;
  earned_to_date: number; paid_to_date: number; owed: number; last_paid: string | null };
export type PayLead = { id: string; at: string; tech: string; customer: string | null; address: string | null; status: LeadStatus;
  counts: boolean; not_counted: string | null; sold_amount: number | null; findings: string[] };
export type Payout = { id: string; tech: string; amount: number; paid_on: string; note: string | null; by: string | null };
export type ReferralPay = { from: string; to: string; today: string; rules: { set_size: number; set_pay: number; credit_pct: number; commission_pct: number };
  rows: PayRow[]; leads: PayLead[]; payouts: Payout[] };

export async function canSeePestPay(): Promise<boolean> {
  if (!supabase) return false;
  const { data } = await supabase.rpc('pest_pay_viewer');
  return data === true;
}
export async function loadReferralPay(from: string, to: string): Promise<ReferralPay> {
  const { data, error } = await sb().rpc('pest_referral_pay', { p_from: from, p_to: to });
  if (error) throw new Error(error.message);
  return data as ReferralPay;
}
export async function markReferralPaid(tech: string, amount: number, note?: string) {
  const { error } = await sb().rpc('pest_referral_mark_paid', { p_tech: tech, p_amount: amount, p_note: note ?? null });
  if (error) throw new Error(error.message);
}
export async function undoReferralPaid(id: string) {
  const { error } = await sb().rpc('pest_referral_undo_paid', { p_id: id });
  if (error) throw new Error(error.message);
}
/** Totals across techs for the header tiles. */
export function payTotals(rows: PayRow[]) {
  return rows.reduce((t, r) => ({ sent: t.sent + r.sent, counted: t.counted + r.counted, sold: t.sold + r.sold,
    earned: t.earned + Number(r.earned), owed: t.owed + Number(r.owed) }), { sent: 0, counted: 0, sold: 0, earned: 0, owed: 0 });
}
