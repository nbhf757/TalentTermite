// Simple crew lead view (Nathan 2026-12-15: "preview a simplified crew lead view"). One screen for the day: big job cards
// (tap to navigate, what we're doing, one big Done), a truck load list, where the crew stands this week, and plain words
// ("Beat the clock by 40 min") instead of "on site vs expected". Points only, never dollars.
import type { Board, Day, Visit } from './crewGame';
import { sumMaterials, type JobMats, type MatTotal } from './boardMaterials';

/** Today's jobs in order: start time, then customer. Cancelled and rescheduled visits drop off the simple view. */
export const todayJobs = (day: Day | undefined): Visit[] =>
  (day?.visits ?? []).filter(v => v.status === 0 || v.status === 1)
    .sort((a, b) => (a.start ?? '99').localeCompare(b.start ?? '99') || (a.customer ?? '').localeCompare(b.customer ?? ''));

/** Driving directions to a job (Google Maps opens the app on a phone). */
export const navLink = (address: string) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;

const hm = (m: number) => { m = Math.round(Math.abs(m)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`; };

/** "Beat the clock" in plain words: on-site minutes (GPS) against the hours the job's points are worth.
 *  Finished jobs: beat it / over it / right on it (within 5 min). Jobs still going: time so far against the clock. */
export function clockLine(onsiteMin: number | undefined, expectedHours: number, finished: boolean): { text: string; tone: 'good' | 'warn' | 'plain' } | null {
  // Small jobs (under half an hour) are mostly setup and paperwork: no clock, so a 6-minute job never reads as "over".
  if (!(expectedHours >= 0.5)) return null;
  const clock = expectedHours * 60;
  if (onsiteMin == null || onsiteMin <= 0) return { text: `⏱ About ${hm(clock)} of work`, tone: 'plain' };
  const diff = clock - onsiteMin;
  if (!finished) return diff >= 0
    ? { text: `⏱ ${hm(onsiteMin)} in, ${hm(diff)} left on the clock`, tone: 'plain' }
    : { text: `⏱ ${hm(onsiteMin)} in, ${hm(-diff)} over the clock`, tone: 'warn' };
  if (diff >= 5) return { text: `🏁 Beat the clock by ${hm(diff)}`, tone: 'good' };
  if (diff <= -5) return { text: `⏱ ${hm(-diff)} over the clock`, tone: 'warn' };
  return { text: '🏁 Right on the clock', tone: 'good' };
}

/** Where the crew stands this week, in one line. */
export function weekRace(board: Board[], crew: string): { place: string; medal: string; text: string } | null {
  const i = board.findIndex(b => b.crew === crew);
  if (i < 0) return null;
  const me = board[i], ahead = board[i - 1], behind = board[i + 1];
  const place = ['1st', '2nd', '3rd', '4th', '5th'][i] ?? `#${i + 1}`;
  const medal = me.points <= 0 ? '' : ['🥇', '🥈', '🥉'][i] ?? '';
  if (!ahead) return { place, medal, text: !behind ? 'Out in front.' : me.points > behind.points
    ? `Ahead of ${behind.crew} by ${me.points - behind.points} pts. Keep it.` : `Tied with ${behind.crew}. Pull ahead today.` };
  const gap = ahead.points - me.points;
  return { place, medal, text: gap === 0 ? `Tied with ${ahead.crew}. Pull ahead today.`
    : `${gap} pts behind ${ahead.crew}. ${gap <= 100 ? 'One good day catches them.' : 'Go get them.'}` };
}

/** Callbacks counted against the crew this week (Mon-today): a clean week so far is a badge. */
export function cleanWeek(days: Day[], monday: string, today: string) {
  const wk = days.filter(x => x.day >= monday && x.day <= today);
  const callbacks = wk.reduce((a, x) => a + x.callbacks, 0), lost = wk.reduce((a, x) => a + x.penalty, 0);
  return { clean: callbacks === 0, callbacks, lost };
}

/** Truck load list for the day's jobs that start today (a multi-day job's materials go out on its first day).
 *  Draft recipes and work that has to be measured on site are listed separately, never guessed. */
export function loadList(jobs: JobMats[]): { totals: MatTotal[]; check: { item: string; customer: string }[]; draft: boolean } {
  const totals = sumMaterials(jobs);
  const check = jobs.flatMap(j => j.unsized.map(item => ({ item, customer: j.customer_name ?? '' })));
  return { totals, check, draft: totals.some(t => t.draft) };
}

/** Today's clock across the finished jobs that have GPS time: minutes beaten (positive) or over (negative). */
export function clockToday(jobs: Visit[], onsite: Record<string, number>, hoursPer100: number, isDone: (v: Visit) => boolean): number | null {
  let total = 0, any = false;
  for (const v of jobs) {
    const e = (v.points * hoursPer100) / 100;
    if (v.reservice || e < 0.5 || !isDone(v) || !(onsite[v.id] > 0)) continue;
    total += e * 60 - onsite[v.id]; any = true;
  }
  return any ? Math.round(total) : null;
}
