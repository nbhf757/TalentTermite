import { describe, expect, it } from 'vitest';
import { crewDays, leaderboard, nextMultText, onTime, streakBonus, streakMult, teamWins, weekChallenge, type GameData, type Visit } from './crewGame';

const rules = { met_pct: 100, callback_penalty: 25, gps_min_minutes: 45, checkoff_days_back: 3 };
const v = (p: Partial<Visit>): Visit => ({ id: Math.random().toString(36), day: '2026-12-14', crew: 'Damage Control', status: 1, points: 100, reservice: false, charged: false, ...p });
const game = (visits: Visit[], extra: Partial<GameData> = {}): GameData => ({
  crew: 'Damage Control', from: '2026-11-01', to: '2026-12-31', today: '2026-12-18', crews: ['Damage Control', 'Vanguard'], rules, excuses: [], weather: [], visits, ...extra,
});
const days = (ds: string[], pts = 100) => ds.map(day => v({ day, points: pts }));
// Workdays Dec 1-12, then the week of Dec 14
const wd = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];

describe('streak multiplier', () => {
  it('steps like the pest game', () => {
    expect([1, 4, 5, 9, 10, 19, 20, 40].map(streakMult)).toEqual([1, 1, 1.2, 1.2, 1.35, 1.35, 1.5, 1.5]);
    expect(nextMultText(3)).toBe('2 more days at goal for 1.2× bonus points');
    expect(nextMultText(25)).toBeNull();
  });
  it('multiplies on-time points from the 5th met day in a row, never the revenue points, and a miss resets it', () => {
    const vis = [...days(wd.slice(0, 6), 110), v({ day: '2026-12-09', points: 50 }), v({ day: '2026-12-09', points: 50, status: 0 }), ...days(wd.slice(7), 100)];
    const early = wd.map(day => ({ day, crew: 'Damage Control', arrive: '08:20' }));
    const d = game(vis, { today: '2026-12-12', ontime: early });
    const b = streakBonus(crewDays(d, 'Damage Control'), onTime(d, 'Damage Control'));
    expect(b.get('2026-12-04')).toBeUndefined(); // 4th day
    expect(b.get('2026-12-07')).toBe(2); // 5th day: +10 on time x 0.2
    expect(b.has('2026-12-10')).toBe(false); // reset by the 12-09 miss
    const board = leaderboard(d, '2026-12-07').find(x => x.crew === 'Damage Control')!;
    expect(board.base).toBe(110 * 2 + 50 + 200); // revenue points untouched
    expect(board.points).toBe(board.base + board.onTime + board.streakPts + board.challengePts);
  });
});

describe('weekly challenge', () => {
  const wk = days(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']);
  const early = ['2026-12-14', '2026-12-15', '2026-12-16'].map(day => ({ day, crew: 'Damage Control', arrive: '08:20' }));
  it('needs 4 goal days, 3 on-time days and no callbacks', () => {
    expect(weekChallenge(game(wk, { ontime: early }), 'Damage Control')).toMatchObject({ goalDays: 4, onTimeDays: 3, won: true });
    expect(weekChallenge(game(wk, { ontime: early.slice(0, 2) }), 'Damage Control').won).toBe(false);
    const cb = [...wk, v({ day: '2026-12-15', reservice: true, charged: true, points: 0 }), v({ day: '2026-12-15', points: 25 })];
    expect(weekChallenge(game(cb, { ontime: early }), 'Damage Control')).toMatchObject({ callbacks: 1, won: false });
  });
  it('adds the bonus to the week board', () => {
    const b = leaderboard(game(wk, { ontime: early })).find(x => x.crew === 'Damage Control')!;
    expect(b).toMatchObject({ base: 400, onTime: 30, challengePts: 50, points: 480 });
  });
});

describe('team wins', () => {
  it('lists goal hits and streak milestones from the last week, newest first', () => {
    const w = teamWins(game([...days(['2026-12-14', '2026-12-15', '2026-12-16']), v({ day: '2026-12-17', points: 160 }), v({ day: '2026-12-16', crew: 'Vanguard', points: 40 })]));
    expect(w.map(x => `${x.crew} ${x.icon}`)).toEqual(['Damage Control 💪', 'Damage Control 🔥', 'Damage Control ✅', 'Damage Control ✅']);
  });
});

describe('google reviews', () => {
  const rv = [{ day: '2026-12-15', who: 'Damage Control', stars: 5, first: 'Fred', comment: 'cleaned up like they were not even there', kind: 'crew' },
    { day: '2026-12-15', who: 'Dakota Rench', stars: 5, kind: 'pest' }];
  it('adds review points to the crew board (pest reviews ignored) and shouts them out first', () => {
    const d = game(days(['2026-12-14', '2026-12-15']), { reviews: rv, review_points: 25 });
    const b = leaderboard(d).find(x => x.crew === 'Damage Control')!;
    expect(b).toMatchObject({ base: 200, reviewPts: 25, reviews: 1 });
    expect(b.points).toBe(225);
    expect(teamWins(d)[0]).toMatchObject({ crew: 'Damage Control', icon: '⭐', review: true });
    expect(teamWins(d)[0].text).toContain('from Fred');
  });
});

describe('off-job stop penalty (Nathan 2026-12-15)', () => {
  it('takes 5 points per full 15 minutes, never multiplied', async () => {
    const { offJobPenalty } = await import('./crewGame');
    expect(offJobPenalty(10)).toBe(0);
    expect(offJobPenalty(15)).toBe(-5);
    expect(offJobPenalty(44)).toBe(-10);
  });
});

describe('team player (Nathan 2026-12-16)', () => {
  it("gives +5 and the badge for a finished return visit on another crew's work", async () => {
    const { teamFixDays, badges } = await import('./crewGame');
    const g = { crew: 'Vanguard', from: '2026-12-01', to: '2026-12-31', today: '2026-12-16', crews: ['Vanguard', 'Wood crew'],
      rules: { met_pct: 100, callback_penalty: 25, gps_min_minutes: 45, checkoff_days_back: 3 }, excuses: [], weather: [],
      visits: [
        { id: 'a', day: '2026-12-15', crew: 'Vanguard', status: 1, points: 0, reservice: true, charged: false, fix_for: 'Wood crew' },
        { id: 'b', day: '2026-12-16', crew: 'Vanguard', status: 0, points: 0, reservice: true, charged: false, fix_for: 'Wood crew' },
        { id: 'c', day: '2026-12-15', crew: 'Wood crew', status: 1, points: 0, reservice: true, charged: true },
      ] } as unknown as Parameters<typeof teamFixDays>[0];
    expect([...teamFixDays(g, 'Vanguard')]).toEqual([['2026-12-15', 5]]); // not-yet-done visit doesn't count
    expect(teamFixDays(g, 'Wood crew').size).toBe(0);
    expect(badges(g, 'Vanguard').find(b => b.key === 'team')!.earned).toBe(true);
  });
});
