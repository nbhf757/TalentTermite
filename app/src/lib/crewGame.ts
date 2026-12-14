// Crew lead game (Nathan 2026-12-14). Each crew lead sees their booked work and what they've finished as POINTS, never
// dollars: 100 points = the crew's daily goal (company monthly goal x crew share / workdays; the goal moves each month).
// The server (crew_game RPC) turns each visit's estimated $ into points and never sends $. Callbacks cost points.
// Streak = days at goal (100 points; Nathan: the goal, not 2x the goal). A light day (under 100 booked) never breaks it,
// but only adds to it when the crew finished what was booked, asked the office for more work, and GPS shows a full day
// on site (5+ hours, so nobody asks, finishes a small job by noon and goes home) (Nathan 2026-12-14).
import { supabase } from './supabase';

export type CheckResult = 'done' | 'partial' | 'blocked';
export type Check = { result: CheckResult; did?: string[]; reason?: string; note?: string; at?: string };
export type Visit = {
  id: string; day: string; crew: string; status: number; points: number; reservice: boolean; charged: boolean;
  job_days?: number; day_n?: number; gps?: number; type?: string;
  /** The job's own work items (proposal / FieldRoutes add-ons), for "what did you do" */
  lines?: string[]; start?: string; customer?: string; address?: string; cause?: string; check?: Check;
};
export type Rules = { met_pct: number; day_points?: number; callback_penalty: number; gps_min_minutes: number; checkoff_days_back: number; office_text?: string | null; ask_min_onsite_hours?: number };
export type GameData = {
  crew: string; from: string; to: string; today: string; crews: string[]; rules: Rules;
  excuses: { day: string; crew: string; reason: string }[];
  asks?: { day: string; crew: string; at: string }[];
  /** GPS minutes on site per crew-day (busiest truck) */
  onsite?: { day: string; crew: string; minutes: number }[];
  weather: { day: string; precip_in: number | null; precip_prob: number | null }[];
  visits: Visit[];
};

/** "What did you do?" = the job's own line items (Nathan 2026-12-14: tied to the proposal, not a standard list), plus Other
 *  with a note for work that wasn't on it. DID_CHIPS is only the fallback when the server sends no lines. */
export const OTHER = 'Other';
export const DID_CHIPS = ['Encapsulation', 'Vapor barrier', 'Dehumidifier', 'Sump / drain', 'Beams / joists', 'Piers / posts',
  'Insulation', 'Fungus treatment', 'Termite treatment', 'Debris / cleanup'];
export const didChoices = (v: Visit): string[] => [...(v.lines?.length ? v.lines : DID_CHIPS), OTHER];
/** Why a visit couldn't be done. Reasons outside the crew's control take the visit out of the day's goal. */
export const BLOCK_REASONS: { key: string; label: string; excused: boolean }[] = [
  { key: 'customer', label: 'Customer not home / cancelled', excused: true },
  { key: 'weather', label: 'Weather', excused: true },
  { key: 'materials', label: 'Materials or equipment missing', excused: true },
  { key: 'time', label: 'Ran out of time', excused: false },
  { key: 'other', label: 'Other', excused: false },
];
const EXCUSED = new Set(BLOCK_REASONS.filter(r => r.excused).map(r => r.key));

export type Credit = { points: number; source: 'you' | 'FieldRoutes' | 'GPS' | null; inGoal: boolean; penalty: number };

/** Points one visit earns toward its day, how we know, whether it counts in the day's goal, and any callback penalty. */
export function credit(v: Visit, today: string, rules: Rules): Credit {
  const happened = v.status === 1 || (v.status === 0 && v.day <= today);
  if (v.reservice) {
    const blocked = v.check?.result === 'blocked' && EXCUSED.has(v.check.reason ?? '');
    return { points: 0, source: null, inGoal: false, penalty: v.charged && happened && !blocked ? rules.callback_penalty : 0 };
  }
  if (v.status !== 0 && v.status !== 1) return { points: 0, source: null, inGoal: false, penalty: 0 }; // cancelled, no-show
  const c = v.check;
  if (c?.result === 'done') return { points: v.points, source: 'you', inGoal: true, penalty: 0 };
  if (c?.result === 'partial') return { points: Math.round(v.points / 2), source: 'you', inGoal: true, penalty: 0 };
  if (c?.result === 'blocked') return { points: 0, source: 'you', inGoal: !EXCUSED.has(c.reason ?? ''), penalty: 0 };
  if (v.status === 1) return { points: v.points, source: 'FieldRoutes', inGoal: true, penalty: 0 };
  if (v.day < today && (v.gps ?? 0) >= rules.gps_min_minutes) return { points: v.points, source: 'GPS', inGoal: true, penalty: 0 };
  return { points: 0, source: null, inGoal: true, penalty: 0 };
}

export type DayState = 'met' | 'missed' | 'today' | 'upcoming' | 'excused' | 'off' | 'light';
export type Day = {
  /** booked = points on the schedule that day; goal = the day's goal (100 points); light = less than the goal booked */
  day: string; booked: number; goal: number; light: boolean; asked: boolean; onsiteHours: number | null; earned: number; penalty: number; net: number; pct: number; state: DayState;
  visits: Visit[]; callbacks: number; excuse?: string; rain: boolean;
};

const RAIN_IN = 0.25;

/** One crew's days in order, with goal, points earned net of callbacks, and met / missed. */
export function crewDays(d: GameData, crew: string): Day[] {
  const byDay = new Map<string, Visit[]>();
  for (const v of d.visits) if (v.crew === crew) byDay.set(v.day, [...(byDay.get(v.day) ?? []), v]);
  return [...byDay.keys()].sort().map(day => {
    const visits = byDay.get(day)!;
    let booked = 0, earned = 0, penalty = 0, callbacks = 0;
    for (const v of visits) {
      const c = credit(v, d.today, d.rules);
      if (c.inGoal) booked += v.points;
      earned += c.points; penalty += c.penalty;
      if (c.penalty) callbacks++;
    }
    const net = earned - penalty;
    const goal = d.rules.day_points ?? 100;
    const excuse = d.excuses.find(e => e.day === day && e.crew === crew)?.reason;
    const w = d.weather.find(x => x.day === day);
    const rain = (w?.precip_in ?? 0) >= RAIN_IN;
    const asked = !!d.asks?.some(a => a.day === day && a.crew === crew);
    const mins = d.onsite?.find(o => o.day === day && o.crew === crew)?.minutes;
    const onsiteHours = mins == null ? null : Math.round(mins / 6) / 10;
    const fullDay = (onsiteHours ?? 0) >= (d.rules.ask_min_onsite_hours ?? 5);
    const light = booked < goal;
    const met = net >= (goal * d.rules.met_pct) / 100;
    const finishedBooked = booked > 0 && net >= (booked * d.rules.met_pct) / 100;
    const state: DayState = day > d.today ? 'upcoming'
      : excuse ? 'excused'
      : booked === 0 && penalty === 0 && net <= 0 ? 'off'
      : met ? 'met'
      : light && finishedBooked ? (asked && fullDay ? 'met' : day === d.today ? 'today' : 'light')
      : day === d.today ? 'today'
      : rain ? 'excused'
      : 'missed';
    return { day, booked, goal, light, asked, onsiteHours, earned, penalty, net, pct: goal ? net / goal : 0, state, visits, callbacks,
      excuse: excuse ?? (state === 'excused' && rain ? 'Rain day' : undefined), rain };
  });
}

/** Current streak (consecutive met days, newest first; off, excused and today-in-progress days are skipped) and the best in the window. */
export function streaks(days: Day[]) {
  let current = 0, best = 0, run = 0, broken = false;
  for (const x of [...days].reverse()) {
    if (x.state === 'upcoming' || x.state === 'today' || x.state === 'off' || x.state === 'excused' || x.state === 'light') continue;
    if (x.state === 'met') { if (!broken) current++; } else broken = true;
  }
  for (const x of days) {
    if (x.state === 'met') best = Math.max(best, ++run);
    else if (x.state === 'missed') run = 0;
  }
  return { current, best };
}

/** Workdays since the crew's last callback that cost points (counts only days that had work). */
export function cleanStreak(days: Day[]) {
  let n = 0;
  for (const x of [...days].reverse()) {
    if (x.state === 'upcoming' || x.state === 'off') continue;
    if (x.penalty > 0) return { days: n, since: x.day };
    n++;
  }
  return { days: n, since: null as string | null };
}

/** Monday of the week holding `day` (YYYY-MM-DD). */
export function weekStart(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export type Board = { crew: string; points: number; goal: number; pct: number; lastWeek: number; streak: number; callbacks: number };

/** Weekly leaderboard: points this week (net of callbacks), % of the week's goal so far, streak, callbacks this month. */
export function leaderboard(d: GameData, week = weekStart(d.today)): Board[] {
  const end = addDays(week, 6), prev = addDays(week, -7), month = d.today.slice(0, 7);
  return d.crews.map(crew => {
    const days = crewDays(d, crew);
    const wk = days.filter(x => x.day >= week && x.day <= end && x.day <= d.today);
    const points = wk.reduce((a, x) => a + x.net, 0), goal = wk.reduce((a, x) => a + x.goal, 0);
    const lastWeek = days.filter(x => x.day >= prev && x.day < week && x.day <= d.today).reduce((a, x) => a + x.net, 0);
    return { crew, points, goal, pct: goal ? points / goal : 0, lastWeek, streak: streaks(days).current,
      callbacks: days.filter(x => x.day.startsWith(month)).reduce((a, x) => a + x.callbacks, 0) };
  }).sort((a, b) => b.points - a.points || b.lastWeek - a.lastWeek);
}

/** Callbacks this month: how many cost points, the points lost, and the crew hours they took (GPS). */
export function callbackCost(days: Day[], month: string) {
  const cbs = days.filter(x => x.day.startsWith(month)).flatMap(x => x.visits.filter(v => v.reservice && (v.status === 1 || v.status === 0) && x.state !== 'upcoming'));
  const charged = days.filter(x => x.day.startsWith(month)).reduce((a, x) => a + x.callbacks, 0);
  const lost = days.filter(x => x.day.startsWith(month)).reduce((a, x) => a + x.penalty, 0);
  const minutes = cbs.reduce((a, v) => a + (v.gps ?? 0), 0);
  return { visits: cbs.length, charged, lost, hours: Math.round(minutes / 6) / 10 };
}

export type Badge = { key: string; icon: string; name: string; how: string; earned: boolean };

/** Badges for one crew. Nothing here pays money; prizes are Nathan's and John's call. */
export function badges(d: GameData, crew: string): Badge[] {
  const days = crewDays(d, crew);
  const { current, best } = streaks(days);
  const top = Math.max(current, best);
  const month = d.today.slice(0, 7);
  const worked = days.filter(x => x.day < d.today && (x.state === 'met' || x.state === 'missed'));
  const monthDays = worked.filter(x => x.day.startsWith(month));
  const lastWeek = weekStart(addDays(weekStart(d.today), -7));
  const perfectWeek = (() => {
    const weeks = new Map<string, Day[]>();
    for (const x of worked) weeks.set(weekStart(x.day), [...(weeks.get(weekStart(x.day)) ?? []), x]);
    return [...weeks.entries()].some(([wk, xs]) => wk < weekStart(d.today) && xs.length >= 3 && xs.every(x => x.state === 'met'));
  })();
  const last5 = worked.slice(-5);
  const logger = last5.length === 5 && last5.every(x => x.visits.filter(v => !v.reservice && v.status >= 0 && v.status <= 1).every(v => !!v.check && !needsDetail(v)));
  const winner = leaderboard(d, lastWeek)[0];
  return [
    { key: 'streak3', icon: '🔥', name: 'On a roll', how: '3 days in a row at goal', earned: top >= 3 },
    { key: 'streak5', icon: '🔥', name: 'Hot week', how: '5 days in a row at goal', earned: top >= 5 },
    { key: 'streak10', icon: '⚡', name: 'Ten straight', how: '10 days in a row at goal', earned: top >= 10 },
    { key: 'streak20', icon: '🏔️', name: 'Unstoppable', how: '20 days in a row at goal', earned: top >= 20 },
    { key: 'perfect', icon: '⭐', name: 'Perfect week', how: 'Every workday of a week at goal', earned: perfectWeek },
    { key: 'hustle', icon: '🙋', name: 'Go-getter', how: 'Asked for more work on a light day and finished it', earned: days.some(x => x.light && x.asked && x.state === 'met') },
    { key: 'big', icon: '💪', name: 'Big day', how: '150+ points in one day', earned: days.some(x => x.day <= d.today && x.net >= 150) },
    { key: 'clean', icon: '🧹', name: 'Clean month', how: 'No callbacks against you all month (10+ workdays)', earned: monthDays.length >= 10 && monthDays.every(x => x.penalty === 0) },
    { key: 'logger', icon: '📋', name: 'Logger', how: 'Checked off every job for 5 workdays', earned: logger },
    { key: 'winner', icon: '🏆', name: 'Week winner', how: 'Most points last week', earned: !!winner && winner.crew === crew && winner.points > 0 },
  ];
}

/** A Done or Part-done check-off still needs "what did you do" (Nathan 2026-12-14: required, not optional). */
export const needsDetail = (v: Visit) => {
  if (v.check?.result !== 'done' && v.check?.result !== 'partial') return false;
  const did = v.check.did ?? [];
  if (did.includes(OTHER)) return !v.check.note?.trim(); // Other needs a few words on what it was
  return did.length === 0 && !v.check.note?.trim();
};

/** Can this crew lead still check off a visit on `day`? Today and the last few days only. */
export const canCheck = (day: string, today: string, back: number) => day <= today && day >= addDays(today, -back);

const db = () => { if (!supabase) throw new Error('The app is not connected to the server.'); return supabase; };

export async function loadGame(crew?: string): Promise<GameData> {
  const r = await db().rpc('crew_game', { p_crew: crew ?? null });
  if (r.error) throw new Error(r.error.message);
  return r.data as GameData;
}

export async function checkOff(id: string, result: CheckResult | null, did: string[] = [], reason?: string, note?: string) {
  const r = await db().rpc('crew_checkoff', { p_appointment: id, p_result: result, p_did: did, p_reason: reason ?? null, p_note: note ?? null });
  if (r.error) throw new Error(r.error.message);
}

export async function askForWork(day: string) {
  const r = await db().rpc('crew_ask_work', { p_day: day });
  if (r.error) throw new Error(r.error.message);
}

/** The crew the signed-in user leads, if any (null before the crew game is set up on the server). */
export async function myCrew(): Promise<string | null> {
  if (!supabase) return null;
  const r = await supabase.rpc('my_crew');
  return r.error ? null : ((r.data as string | null) ?? null);
}
