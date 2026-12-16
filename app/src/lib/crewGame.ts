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
  lines?: string[];
  /** FieldRoutes tech notes (what the crew typed in FieldRoutes) */
  notes?: string;
  /** FieldRoutes status Re-Scheduled */
  resched?: boolean;
  /** this is the job's last scheduled day (or a one-day job): items tick when FieldRoutes completes it */
  last_day?: boolean; start?: string; customer?: string; address?: string; cause?: string; check?: Check;
  /** Callbacks are charged to the crew that did the original job (Nathan 2026-12-14). On that crew's board the callback
   *  shows as its own row (id ends ':cb') with owed_from = the crew sent to fix it; read-only, never checked off. */
  owed_from?: string;
  /** callback this crew ran on another crew's work (costs this crew nothing) */
  fix_for?: string;
  /** the original job's date, and the office's note on the callback's cause */
  orig_day?: string; cause_note?: string;
};
export type Rules = { met_pct: number; day_points?: number; callback_penalty: number; gps_min_minutes: number; checkoff_days_back: number; office_text?: string | null; ask_min_onsite_hours?: number;
  ontime_target?: string; ontime_grace?: number; ontime_points?: number; leave_by?: string };
export type GameData = {
  crew: string; from: string; to: string; today: string; crews: string[]; rules: Rules;
  excuses: { day: string; crew: string; reason: string }[];
  asks?: { day: string; crew: string; at: string }[];
  /** GPS minutes on site per crew-day (busiest truck) */
  onsite?: { day: string; crew: string; minutes: number }[];
  weather: { day: string; precip_in: number | null; precip_prob: number | null }[];
  /** first GPS arrival at a job per crew-day, HH:MM Eastern */
  ontime?: { day: string; crew: string; arrive: string; left?: string }[];
  visits: Visit[];
  /** Google reviews credited to crews (client-attached from review_shoutouts, Nathan 2026-12-15) */
  reviews?: { day: string; who: string; stars: number; first?: string | null; comment?: string | null; kind?: string }[];
  review_points?: number;
  /** Minutes parked at off-job places per crew-day (truck GPS, client-attached from crew_time; Nathan 2026-12-15:
   *  "not if they're sitting there ... the goal is efficiency" -> off-job stops cost points) */
  offjob?: { day: string; crew: string; minutes: number }[];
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
      : booked === 0 && net <= 0 ? 'off' // a callback on old work landing on a day off doesn't break the streak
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
    if (x.state === 'upcoming') continue;
    if (x.penalty > 0) return { days: n, since: x.day }; // also on a day off (a callback on old work run by another crew)
    if (x.state === 'off') continue;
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

// ---- On-time score, by truck GPS, separate from points. Nathan 2026-12-16: out of the shop by 8:00 AM and at the
// first job by 9:00 AM (was first job by 8:30 + 15 min grace). Each check is half the on-time points: both met = +10,
// one met = 0, both missed = -10. A day with no leave time (no GPS stop) is scored on the arrival half only. ----
const mins = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
export type OnTime = { day: string; arrive: string; left?: string; late: number; leftLate?: number; score: number };
export function onTime(d: GameData, crew: string): OnTime[] {
  const target = mins(d.rules.ontime_target ?? '09:00'), grace = d.rules.ontime_grace ?? 0, p = d.rules.ontime_points ?? 10;
  const leaveBy = d.rules.leave_by ? mins(d.rules.leave_by) : null;
  const half = leaveBy == null ? p : p / 2;
  return (d.ontime ?? []).filter(o => o.crew === crew && o.day <= d.today && new Date(`${o.day}T12:00:00Z`).getUTCDay() % 6 !== 0)
    .map(o => {
      const late = mins(o.arrive) - target;
      let score = late <= 0 ? half : late <= grace ? 0 : -half;
      let leftLate: number | undefined;
      if (leaveBy != null && o.left) { leftLate = mins(o.left) - leaveBy; score += leftLate <= 0 ? half : -half; }
      return { day: o.day, arrive: o.arrive, left: o.left, late, leftLate, score };
    })
    .sort((a, b) => a.day.localeCompare(b.day));
}
/** "Out by 8:00 AM and at the first job by 9:00 AM" (or the arrival rule alone). */
export function onTimeRule(r: Rules, clock: (hhmm: string) => string): string {
  const arrive = `at the first job by ${clock(r.ontime_target ?? '09:00')}`;
  return r.leave_by ? `Out of the shop by ${clock(r.leave_by)} and ${arrive}` : arrive[0].toUpperCase() + arrive.slice(1);
}
/** Days in a row at or before the target (most recent first). */
export const onTimeStreak = (rows: OnTime[]) => { let n = 0; for (const r of [...rows].reverse()) { if (r.score > 0) n++; else break; } return n; };

// ---- Pest-style extras (Nathan 2026-12-15: "mimic the gamification of the pest tech view"): a streak multiplier on
// points and a weekly challenge bonus. Same metrics the crew already has: goal days, on-time arrivals, callbacks. ----

/** Streak multiplier, the pest game's steps: 5+ days at goal 1.2x, 10+ 1.35x, 20+ 1.5x. */
export const STREAK_MULT: [number, number][] = [[5, 1.2], [10, 1.35], [20, 1.5]];
export const streakMult = (n: number) => [...STREAK_MULT].reverse().find(([k]) => n >= k)?.[1] ?? 1;
/** "3 more days at goal for 1.2x points", or null once maxed. */
export function nextMultText(n: number): string | null {
  const next = STREAK_MULT.find(([k]) => n < k);
  if (!next) return null;
  const left = next[0] - n;
  return `${left} more day${left === 1 ? '' : 's'} at goal for ${next[1]}× bonus points`;
}
/** Extra points the streak adds to a day's BEHAVIOR points (Nathan 2026-12-15: never multiply the 100-point revenue
 *  points). Behavior points per day = the on-time score when it's positive (on site by the target). The streak counted
 *  through that day sets the multiplier; off, excused, light and in-progress days are skipped and a miss resets it. */
export function streakBonus(days: Day[], ot: OnTime[] = [], reviewPts: Map<string, number> = new Map()): Map<string, number> {
  const out = new Map<string, number>();
  const early = new Map(ot.filter(o => o.score > 0).map(o => [o.day, o.score]));
  let run = 0;
  for (const x of days) {
    if (x.state === 'met') run++; else if (x.state === 'missed') run = 0;
    const m = streakMult(run), pts = (early.get(x.day) ?? 0) + (reviewPts.get(x.day) ?? 0);
    if (m > 1 && pts > 0) out.set(x.day, Math.round(pts * (m - 1)));
  }
  return out;
}

/** Review points per day for one crew (+points per credited 4-5 star Google review, Nathan 2026-12-15). */
export function reviewDays(d: GameData, crew: string): Map<string, number> {
  const out = new Map<string, number>(), p = d.review_points ?? 25;
  for (const r of d.reviews ?? []) if (r.who === crew && (r.kind ?? 'crew') === 'crew') out.set(r.day, (out.get(r.day) ?? 0) + p);
  return out;
}

/** Off-job stops (Nathan 2026-12-15, picked "Pace + wasted-time penalty"): parked somewhere that isn't a job, the shop,
 *  an approved stop or the 30-minute lunch costs 5 points per full 15 minutes. Never multiplied. */
export const OFFJOB = { every: 15, points: 5 };
export const offJobPenalty = (minutes: number) => { const n = Math.floor(Math.max(0, minutes) / OFFJOB.every); return n ? -OFFJOB.points * n : 0; };
/** Off-job penalty per day for one crew (0 days left out). */
export function offJobDays(d: GameData, crew: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const o of d.offjob ?? []) if (o.crew === crew) { const p = offJobPenalty(o.minutes); if (p) out.set(o.day, p); }
  return out;
}

/** Team player (Nathan 2026-12-16): a crew that runs a callback on another crew's work (fix_for) gets +5 once it's done
 *  in FieldRoutes, plus the Team Player badge. Flat, not multiplied. The callback is still charged to the original crew. */
export const TEAM_FIX_POINTS = 5;
export function teamFixDays(d: GameData, crew: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const v of d.visits) if (v.crew === crew && v.reservice && v.fix_for && v.fix_for !== crew && v.status === 1 && v.day <= d.today)
    out.set(v.day, (out.get(v.day) ?? 0) + TEAM_FIX_POINTS);
  return out;
}

/** The weekly challenge: hit goal on 4 days, on site by the target on 3, no callbacks -> +50. */
export const CHALLENGE = { needGoal: 4, needOnTime: 3, bonus: 50 };
export type Challenge = { week: string; goalDays: number; onTimeDays: number; callbacks: number; won: boolean } & typeof CHALLENGE;
export function weekChallenge(d: GameData, crew: string, week = weekStart(d.today), days = crewDays(d, crew)): Challenge {
  const end = addDays(week, 6);
  const wk = days.filter(x => x.day >= week && x.day <= end && x.day <= d.today);
  const goalDays = wk.filter(x => x.state === 'met' || (x.state === 'today' && x.net >= (x.goal * d.rules.met_pct) / 100)).length;
  const onTimeDays = onTime(d, crew).filter(o => o.day >= week && o.day <= end && o.score > 0).length;
  const callbacks = wk.reduce((a, x) => a + x.callbacks, 0);
  return { ...CHALLENGE, week, goalDays, onTimeDays, callbacks, won: goalDays >= CHALLENGE.needGoal && onTimeDays >= CHALLENGE.needOnTime && callbacks === 0 };
}

/** prev = the same crew's points in the previous week (or month, for the month board). points = base (job points net
 *  of callbacks, never multiplied) + behavior points: on-time score, its streak multiplier, and the weekly challenge.
 *  pct stays base / goal. */
export type Board = { crew: string; points: number; base: number; offJobPts?: number; teamPts?: number; teamFixes?: number; reviewPts?: number; reviews?: number; streakPts: number; challengePts: number; goal: number; pct: number; prev: number; streak: number; callbacks: number; onTime: number };

/** Crews ranked by points so far in a period, net of callbacks (each crew's points scale to its own goal, so it's fair). */
function board(d: GameData, from: string, to: string, prevFrom: string, prevTo: string): Board[] {
  const month = d.today.slice(0, 7);
  return d.crews.map(crew => {
    const days = crewDays(d, crew);
    const ot = onTime(d, crew), rv = reviewDays(d, crew), oj = offJobDays(d, crew), tf = teamFixDays(d, crew);
    const bonus = streakBonus(days, ot, rv);
    const total = (a: string, b: string) => {
      const xs = days.filter(x => x.day >= a && x.day <= b && x.day <= d.today);
      const base = xs.reduce((s, x) => s + x.net, 0), streakPts = xs.reduce((s, x) => s + (bonus.get(x.day) ?? 0), 0);
      const onTimePts = ot.filter(o => o.day >= a && o.day <= b && o.day <= d.today).reduce((s, o) => s + o.score, 0);
      const reviewPts = [...rv].filter(([k]) => k >= a && k <= b && k <= d.today).reduce((s, [, v]) => s + v, 0);
      const offJobPts = [...oj].filter(([k]) => k >= a && k <= b && k <= d.today).reduce((s, [, v]) => s + v, 0);
      const teamPts = [...tf].filter(([k]) => k >= a && k <= b && k <= d.today).reduce((s, [, v]) => s + v, 0);
      let challengePts = 0; // each week whose Monday falls in the period
      for (let wk = weekStart(a) < a ? addDays(weekStart(a), 7) : a; wk <= b && wk <= d.today; wk = addDays(wk, 7))
        if (weekChallenge(d, crew, wk, days).won) challengePts += CHALLENGE.bonus;
      return { base, onTimePts, reviewPts, offJobPts, teamPts, streakPts, challengePts, goal: xs.reduce((s, x) => s + x.goal, 0) };
    };
    const sumUp = (x: ReturnType<typeof total>) => x.base + x.onTimePts + x.reviewPts + x.offJobPts + x.teamPts + x.streakPts + x.challengePts;
    const cur = total(from, to), points = sumUp(cur);
    const p = total(prevFrom, prevTo), prev = sumUp(p);
    const onTimeP = cur.onTimePts;
    return { crew, points, base: cur.base, offJobPts: cur.offJobPts, teamPts: cur.teamPts, teamFixes: cur.teamPts / TEAM_FIX_POINTS, reviewPts: cur.reviewPts, reviews: cur.reviewPts / (d.review_points ?? 25), streakPts: cur.streakPts, challengePts: cur.challengePts, goal: cur.goal, pct: cur.goal ? cur.base / cur.goal : 0, prev, streak: streaks(days).current, onTime: onTimeP,
      callbacks: days.filter(x => x.day.startsWith(month)).reduce((a, x) => a + x.callbacks, 0) };
  }).sort((a, b) => b.points - a.points || b.prev - a.prev);
}

/** This week's leaderboard (Mon-Sun); prev = last week. */
export function leaderboard(d: GameData, week = weekStart(d.today)): Board[] {
  return board(d, week, addDays(week, 6), addDays(week, -7), addDays(week, -1));
}

/** This month's leaderboard (Nathan 2026-12-14: week and month); prev = last month. */
export function monthBoard(d: GameData, month = d.today.slice(0, 7)): Board[] {
  const first = `${month}-01`;
  const lastFirst = addDays(first, -1).slice(0, 7) + '-01';
  return board(d, first, addDays(addDays(first, 32).slice(0, 7) + '-01', -1), lastFirst, addDays(first, -1));
}

/** Callbacks this month: how many cost points, the points lost, and the crew hours they took (GPS). */
export function callbackCost(days: Day[], month: string) {
  const cbs = days.filter(x => x.day.startsWith(month)).flatMap(x => x.visits.filter(v => v.reservice && (v.status === 1 || v.status === 0) && x.state !== 'upcoming'));
  const charged = days.filter(x => x.day.startsWith(month)).reduce((a, x) => a + x.callbacks, 0);
  const lost = days.filter(x => x.day.startsWith(month)).reduce((a, x) => a + x.penalty, 0);
  const minutes = cbs.reduce((a, v) => a + (v.gps ?? 0), 0);
  return { visits: cbs.length, charged, lost, hours: Math.round(minutes / 6) / 10 };
}

/** This month's callbacks for the crew page's tappable list: the crew's own callbacks (theirs or fixing another crew's
 *  work) and callbacks on their earlier work that another crew ran. Newest first. */
export function callbackList(days: Day[], month: string, today: string, rules: Rules) {
  return days.filter(x => x.day.startsWith(month) && x.state !== 'upcoming')
    .flatMap(x => x.visits.filter(v => v.reservice && (v.status === 1 || v.status === 0)).map(v => ({ v, lost: credit(v, today, rules).penalty })))
    .sort((a, b) => b.v.day.localeCompare(a.v.day));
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
  const early5 = onTimeStreak(onTime(d, crew)) >= 5;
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
    { key: 'early', icon: '⏰', name: 'Early bird', how: `${onTimeRule(d.rules, t => t)} five workdays in a row`, earned: early5 },
    { key: 'team', icon: '🤝', name: 'Team Player', how: "Ran a callback on another crew's work", earned: teamFixDays(d, crew).size > 0 },
    { key: 'winner', icon: '🏆', name: 'Week winner', how: 'Most points last week', earned: !!winner && winner.crew === crew && winner.points > 0 },
  ];
}

/** A Done or Part-done check-off still needs "what did you do" (Nathan 2026-12-14: required, not optional). */
export const needsDetail = (v: Visit) => {
  if (v.check?.result !== 'done' && v.check?.result !== 'partial') return false;
  if (v.status === 1) return false; // FieldRoutes has it complete; the lead's FieldRoutes notes cover it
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

/** sms: link that opens Messages with the text filled in: iPhone wants "&body=", Android "?body="; "?&body=" works on both. */
export const smsLink = (num: string, body: string) => `sms:${num}?&body=${encodeURIComponent(body)}`;

/** Team wins (the pest game's shout-outs, Nathan 2026-12-15): goal hits, big days, streak milestones and challenges won
 *  across every crew in the last 7 days, newest first. */
export type Win = { day: string; crew: string; icon: string; text: string; review?: boolean };
export function teamWins(d: GameData, limit = 8): Win[] {
  const from = addDays(d.today, -7), out: Win[] = [];
  for (const crew of d.crews) {
    const days = crewDays(d, crew);
    let run = 0;
    for (const x of days) {
      if (x.state === 'met') run++; else if (x.state === 'missed') run = 0;
      if (x.day < from || x.day >= d.today || x.state !== 'met') continue;
      if ([3, 5, 10, 20].includes(run)) out.push({ day: x.day, crew, icon: '🔥', text: `hit a ${run}-day streak` });
      else if (x.net >= 150) out.push({ day: x.day, crew, icon: '💪', text: `had a ${x.net}-pt day` });
      else out.push({ day: x.day, crew, icon: '✅', text: `hit goal (${x.net} pts)` });
    }
    const last = addDays(weekStart(d.today), -7);
    if (last >= addDays(from, -7) && weekChallenge(d, crew, last, days).won) out.push({ day: addDays(last, 4), crew, icon: '🎯', text: "won last week's challenge" });
  }
  for (const v of d.visits) if (v.reservice && v.fix_for && v.fix_for !== v.crew && v.status === 1 && v.day >= from && v.day <= d.today)
    out.push({ day: v.day, crew: v.crew, icon: '🤝', text: `helped out ${v.fix_for} with a return visit (+${TEAM_FIX_POINTS})` });
  for (const r of d.reviews ?? []) if (r.day >= from && (r.kind ?? 'crew') === 'crew') {
    const c = (r.comment ?? '').replace(/\s+/g, ' ').trim();
    out.push({ day: r.day, crew: r.who, icon: '⭐', review: true,
      text: `got a ${r.stars}★ Google review${r.first ? ` from ${r.first}` : ''}${c ? `: “${c.length > 80 ? `${c.slice(0, 80).replace(/\s\S*$/, '')}…` : c}”` : ''}` });
  }
  return out.sort((a, b) => Number(!!b.review) - Number(!!a.review) || b.day.localeCompare(a.day)).slice(0, limit);
}
