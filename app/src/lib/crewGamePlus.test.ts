import { describe, expect, it } from 'vitest';
import { crewDays, leaderboard, nextMultText, streakBonus, streakMult, teamWins, weekChallenge, type GameData, type Visit } from './crewGame';

const rules = { met_pct: 100, callback_penalty: 25, gps_min_minutes: 45, checkoff_days_back: 3 };
const v = (p: Partial<Visit>): Visit => ({ id: Math.random().toString(36), day: '2026-12-14', crew: 'Sonic', status: 1, points: 100, reservice: false, charged: false, ...p });
const game = (visits: Visit[], extra: Partial<GameData> = {}): GameData => ({
  crew: 'Sonic', from: '2026-11-01', to: '2026-12-31', today: '2026-12-18', crews: ['Sonic', 'Vanguard'], rules, excuses: [], weather: [], visits, ...extra,
});
const days = (ds: string[], pts = 100) => ds.map(day => v({ day, points: pts }));
// Workdays Dec 1-12, then the week of Dec 14
const wd = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];

describe('streak multiplier', () => {
  it('steps like the pest game', () => {
    expect([1, 4, 5, 9, 10, 19, 20, 40].map(streakMult)).toEqual([1, 1, 1.2, 1.2, 1.35, 1.35, 1.5, 1.5]);
    expect(nextMultText(3)).toBe('2 more days at goal for 1.2× points');
    expect(nextMultText(25)).toBeNull();
  });
  it('adds bonus points from the 5th met day in a row, and a miss resets it', () => {
    const d = game([...days(wd.slice(0, 6), 110), v({ day: '2026-12-09', points: 50 }), v({ day: '2026-12-09', points: 50, status: 0 }), ...days(wd.slice(7), 100)], { today: '2026-12-12' });
    const b = streakBonus(crewDays(d, 'Sonic'));
    expect(b.get('2026-12-07')).toBe(22); // 5th day: 110 x 0.2
    expect(b.get('2026-12-08')).toBe(22);
    expect(b.has('2026-12-10')).toBe(false); // reset by the 12-09 miss
  });
});

describe('weekly challenge', () => {
  const wk = days(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']);
  const early = ['2026-12-14', '2026-12-15', '2026-12-16'].map(day => ({ day, crew: 'Sonic', arrive: '08:20' }));
  it('needs 4 goal days, 3 on-time days and no callbacks', () => {
    expect(weekChallenge(game(wk, { ontime: early }), 'Sonic')).toMatchObject({ goalDays: 4, onTimeDays: 3, won: true });
    expect(weekChallenge(game(wk, { ontime: early.slice(0, 2) }), 'Sonic').won).toBe(false);
    const cb = [...wk, v({ day: '2026-12-15', reservice: true, charged: true, points: 0 }), v({ day: '2026-12-15', points: 25 })];
    expect(weekChallenge(game(cb, { ontime: early }), 'Sonic')).toMatchObject({ callbacks: 1, won: false });
  });
  it('adds the bonus to the week board', () => {
    const b = leaderboard(game(wk, { ontime: early })).find(x => x.crew === 'Sonic')!;
    expect(b).toMatchObject({ base: 400, challengePts: 50, points: 450 });
  });
});

describe('team wins', () => {
  it('lists goal hits and streak milestones from the last week, newest first', () => {
    const w = teamWins(game([...days(['2026-12-14', '2026-12-15', '2026-12-16']), v({ day: '2026-12-17', points: 160 }), v({ day: '2026-12-16', crew: 'Vanguard', points: 40 })]));
    expect(w.map(x => `${x.crew} ${x.icon}`)).toEqual(['Sonic 💪', 'Sonic 🔥', 'Sonic ✅', 'Sonic ✅']);
  });
});
