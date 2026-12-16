import { describe, expect, it } from 'vitest';
import { badges, callbackCost, callbackList, monthBoard, didChoices, onTime, onTimeRule, onTimeStreak, smsLink, needsDetail, canCheck, cleanStreak, credit, crewDays, leaderboard, streaks, weekStart, type GameData, type Visit } from './crewGame';

const rules = { met_pct: 90, callback_penalty: 25, gps_min_minutes: 45, checkoff_days_back: 3 };
const v = (p: Partial<Visit>): Visit => ({ id: Math.random().toString(36), day: '2026-12-14', crew: 'Damage Control', status: 1, points: 50, reservice: false, charged: false, ...p });
const game = (visits: Visit[], extra: Partial<GameData> = {}): GameData => ({
  crew: 'Damage Control', from: '2026-11-01', to: '2026-12-31', today: '2026-12-14', crews: ['Damage Control', "Will's Crew"], rules, excuses: [], weather: [], visits, ...extra,
});

describe('credit', () => {
  it('takes the crew lead check-off first, then FieldRoutes, then GPS on a past day', () => {
    expect(credit(v({ status: 0, check: { result: 'done' } }), '2026-12-14', rules)).toMatchObject({ points: 50, source: 'you' });
    expect(credit(v({ status: 1 }), '2026-12-14', rules)).toMatchObject({ points: 50, source: 'FieldRoutes' });
    expect(credit(v({ status: 0, day: '2026-12-12', gps: 60 }), '2026-12-14', rules)).toMatchObject({ points: 50, source: 'GPS' });
    expect(credit(v({ status: 0, day: '2026-12-12', gps: 20 }), '2026-12-14', rules)).toMatchObject({ points: 0, inGoal: true });
    expect(credit(v({ status: 0, gps: 90 }), '2026-12-14', rules).points).toBe(0); // GPS only counts once the day is over
  });
  it('gives half for part done and takes not-our-fault visits out of the goal', () => {
    expect(credit(v({ check: { result: 'partial' } }), '2026-12-14', rules).points).toBe(25);
    expect(credit(v({ check: { result: 'blocked', reason: 'weather' } }), '2026-12-14', rules).inGoal).toBe(false);
    expect(credit(v({ check: { result: 'blocked', reason: 'time' } }), '2026-12-14', rules).inGoal).toBe(true);
    expect(credit(v({ status: -2 }), '2026-12-14', rules).inGoal).toBe(false);
  });
  it('charges a quality callback once it happens, and never an excused one', () => {
    expect(credit(v({ reservice: true, charged: true, points: 0 }), '2026-12-14', rules).penalty).toBe(25);
    expect(credit(v({ reservice: true, charged: true, status: 0, day: '2026-12-20' }), '2026-12-14', rules).penalty).toBe(0);
    expect(credit(v({ reservice: true, charged: false }), '2026-12-14', rules).penalty).toBe(0);
    expect(credit(v({ reservice: true, charged: true, status: -2 }), '2026-12-14', rules).penalty).toBe(0);
  });
});

describe('days and streaks', () => {
  const visits = [
    v({ day: '2026-12-08', points: 100 }),
    v({ day: '2026-12-09', points: 100, status: 0 }), // missed
    v({ day: '2026-12-10', points: 100 }),
    v({ day: '2026-12-11', points: 100 }), v({ day: '2026-12-11', reservice: true, charged: true, points: 0 }), // 100 - 25 = 75% -> missed
    v({ day: '2026-12-12', points: 60 }),
    v({ day: '2026-12-14', points: 80, status: 0 }), // today in progress
    v({ day: '2026-12-15', points: 90, status: 0 }),
  ];
  it('sets the day goal at 100 points even when more is booked', () => {
    const d = crewDays(game([v({ points: 103, day: '2026-12-11' }), v({ points: 100, day: '2026-12-11', status: 0 })]), 'Damage Control');
    expect(d[0]).toMatchObject({ booked: 203, goal: 100, net: 103, state: 'met' });
  });
  it('lets a finished light day count only when the crew asked for more work, and never breaks the streak for it', () => {
    const visits = [v({ day: '2026-12-10', points: 100 }), v({ day: '2026-12-11', points: 40 }), v({ day: '2026-12-12', points: 40, status: 0 })];
    const plain = crewDays(game(visits), 'Damage Control');
    expect(plain.map(x => x.state)).toEqual(['met', 'light', 'missed']);
    const ask = { asks: [{ day: '2026-12-11', crew: 'Damage Control', at: '' }], onsite: [{ day: '2026-12-11', crew: 'Damage Control', minutes: 330 }] };
    const asked = crewDays(game(visits, ask), 'Damage Control');
    expect(asked[1]).toMatchObject({ state: 'met', light: true, asked: true, onsiteHours: 5.5 });
    expect(streaks(crewDays(game(visits.slice(0, 2)), 'Damage Control'))).toEqual({ current: 1, best: 1 });
    expect(streaks(crewDays(game(visits.slice(0, 2), ask), 'Damage Control'))).toEqual({ current: 2, best: 2 });
  });
  it('does not count an asked light day without a full day on site by GPS', () => {
    const visits = [v({ day: '2026-12-11', points: 40 })];
    expect(crewDays(game(visits, { asks: [{ day: '2026-12-11', crew: 'Damage Control', at: '' }], onsite: [{ day: '2026-12-11', crew: 'Damage Control', minutes: 200 }] }), 'Damage Control')[0].state).toBe('light');
    expect(crewDays(game(visits, { asks: [{ day: '2026-12-11', crew: 'Damage Control', at: '' }] }), 'Damage Control')[0].state).toBe('light');
  });
  it('scores each day and marks met, missed, today and upcoming', () => {
    const d = crewDays(game(visits), 'Damage Control');
    expect(d.map(x => x.state)).toEqual(['met', 'missed', 'met', 'missed', 'light', 'today', 'upcoming']);
    expect(d[3]).toMatchObject({ goal: 100, earned: 100, penalty: 25, net: 75, callbacks: 1 });
  });
  it('counts the current streak back from the last finished day and keeps the best', () => {
    expect(streaks(crewDays(game(visits), 'Damage Control'))).toEqual({ current: 0, best: 1 });
    const good = visits.map(x => ({ ...x, status: x.day < '2026-12-14' ? 1 : x.status, reservice: false, charged: false }));
    expect(streaks(crewDays(game(good), 'Damage Control'))).toEqual({ current: 4, best: 4 });
  });
  it('freezes the streak on an excused day or a rain day instead of breaking it', () => {
    const ex = game(visits, { excuses: [{ day: '2026-12-11', crew: 'Damage Control', reason: 'Truck broke down' }], weather: [{ day: '2026-12-09', precip_in: 0.6, precip_prob: 90 }] });
    const d = crewDays(ex, 'Damage Control');
    expect(d[1].state).toBe('excused');
    expect(d[3]).toMatchObject({ state: 'excused', excuse: 'Truck broke down' });
    expect(streaks(d).current).toBe(2);
  });
  it('counts workdays since the last callback that cost points', () => {
    expect(cleanStreak(crewDays(game(visits), 'Damage Control'))).toEqual({ days: 2, since: '2026-12-11' });
  });
});

describe('leaderboard, callbacks and badges', () => {
  const visits = [
    v({ day: '2026-12-14', points: 80 }),
    v({ day: '2026-12-14', crew: "Will's Crew", points: 120 }),
    v({ day: '2026-12-10', crew: 'Damage Control', points: 0, reservice: true, charged: true, gps: 90 }),
    v({ day: '2026-12-10', crew: 'Damage Control', points: 0, reservice: true, charged: false, gps: 30 }),
  ];
  it('ranks crews by points this month too, with last month as prev', () => {
    const m = monthBoard(game([...visits, v({ day: '2026-12-02', crew: 'Damage Control', points: 300 }), v({ day: '2026-11-20', crew: "Will's Crew", points: 90 })]));
    expect(m.map(x => [x.crew, x.points])).toEqual([['Damage Control', 355], ["Will's Crew", 120]]);
    expect(m[1].prev).toBe(90);
  });
  it('ranks crews by points this week', () => {
    const b = leaderboard(game(visits));
    expect(b.map(x => x.crew)).toEqual(["Will's Crew", 'Damage Control']);
    expect(b[1]).toMatchObject({ points: 80, callbacks: 1 });
  });
  it('lists this month\'s callbacks newest first with the points each cost', () => {
    const list = callbackList(crewDays(game(visits), 'Damage Control'), '2026-12', '2026-12-14', rules);
    expect(list.map(x => x.lost)).toEqual([25, 0]);
  });
  it('charges a callback on old work to a day off without breaking the streak, and resets the clean count', () => {
    const owed = [
      v({ day: '2026-12-11', points: 100 }),
      v({ id: 'a:cb', day: '2026-12-12', points: 0, reservice: true, charged: true, owed_from: "Will's Crew", orig_day: '2026-09-02' }),
      v({ day: '2026-12-14', points: 100 }),
    ];
    const d = crewDays(game(owed), 'Damage Control');
    expect(d.find(x => x.day === '2026-12-12')).toMatchObject({ state: 'off', penalty: 25 });
    expect(streaks(d).current).toBe(2);
    expect(cleanStreak(d).since).toBe('2026-12-12');
  });
  it('totals the callbacks this month and the hours they took', () => {
    expect(callbackCost(crewDays(game(visits), 'Damage Control'), '2026-12')).toEqual({ visits: 2, charged: 1, lost: 25, hours: 2 });
  });
  it('awards Big day and Week winner', () => {
    const big = game([v({ day: '2026-12-09', points: 160 }), v({ day: '2026-12-09', crew: "Will's Crew", points: 40 })]);
    const b = badges(big, 'Damage Control');
    expect(b.find(x => x.key === 'big')?.earned).toBe(true);
    expect(b.find(x => x.key === 'winner')?.earned).toBe(true);
    expect(badges(big, "Will's Crew").find(x => x.key === 'winner')?.earned).toBe(false);
  });
});

describe('dates', () => {
  it('finds the Monday of a week and the check-off window', () => {
    expect(weekStart('2026-12-14')).toBe('2026-12-14');
    expect(weekStart('2026-12-20')).toBe('2026-12-14');
    expect(canCheck('2026-12-11', '2026-12-14', 3)).toBe(true);
    expect(canCheck('2026-12-10', '2026-12-14', 3)).toBe(false);
    expect(canCheck('2026-12-15', '2026-12-14', 3)).toBe(false);
  });
});

describe('job detail', () => {
  it('flags a Done check-off with no detail', () => {
    expect(needsDetail(v({ status: 0, check: { result: 'done' } }))).toBe(true);
    expect(needsDetail(v({ status: 1, check: { result: 'done' } }))).toBe(false); // completed in FieldRoutes: nothing to add
    expect(needsDetail(v({ status: 0, check: { result: 'done', did: ['Vapor barrier'] } }))).toBe(false);
    expect(needsDetail(v({ status: 0, check: { result: 'partial', note: 'Half the joists' } }))).toBe(false);
    expect(needsDetail(v({ status: 0, check: { result: 'blocked', reason: 'weather' } }))).toBe(false);
    expect(needsDetail(v({ status: 0, check: { result: 'done', did: ['Other'] } }))).toBe(true);
    expect(needsDetail(v({ status: 0, check: { result: 'done', did: ['Beam Install', 'Other'], note: 'Extra sill plate' } }))).toBe(false);
  });
  it('offers the job\'s own line items plus Other', () => {
    expect(didChoices(v({ lines: ['Beam Install', 'Strong Posts'] }))).toEqual(['Beam Install', 'Strong Posts', 'Other']);
    expect(didChoices(v({})).slice(-1)).toEqual(['Other']);
  });
  it('scores out by 8:00 and first job by 9:00, half the points each (Nathan 2026-12-16)', () => {
    const d = game([], { rules: { ...rules, ontime_target: '09:00', ontime_grace: 0, leave_by: '08:00' }, ontime: [
      { day: '2026-12-08', crew: 'Damage Control', arrive: '08:40', left: '07:55' }, { day: '2026-12-09', crew: 'Damage Control', arrive: '08:59', left: '08:10' },
      { day: '2026-12-10', crew: 'Damage Control', arrive: '09:05', left: '08:00' }, { day: '2026-12-11', crew: 'Damage Control', arrive: '09:20', left: '08:15' },
      { day: '2026-12-12', crew: 'Damage Control', arrive: '08:20' }] });
    const rows = onTime(d, 'Damage Control');
    expect(rows.map(r => r.score)).toEqual([10, 0, 0, -10]);
    expect(onTimeStreak(rows.slice(0, 1))).toBe(1);
    expect(onTimeStreak(rows.slice(0, 2))).toBe(0);
    const noLeave = onTime(game([], { today: '2026-12-15', rules: { ...rules, ontime_target: '09:00', ontime_grace: 0, leave_by: '08:00' },
      ontime: [{ day: '2026-12-15', crew: 'Damage Control', arrive: '08:50' }] }), 'Damage Control');
    expect(noLeave[0].score).toBe(5); // no GPS leave time: arrival half only
    expect(onTimeRule({ ...rules, ontime_target: '09:00', leave_by: '08:00' }, t => t)).toBe('Out of the shop by 08:00 and at the first job by 09:00');
  });
  it('scores on-time arrival at the first job (old rule, no leave time)', () => {
    const d = game([], { rules: { ...rules, ontime_target: '08:30', ontime_grace: 15 }, ontime: [
      { day: '2026-12-08', crew: 'Damage Control', arrive: '08:25' }, { day: '2026-12-09', crew: 'Damage Control', arrive: '08:30' },
      { day: '2026-12-10', crew: 'Damage Control', arrive: '08:44' }, { day: '2026-12-11', crew: 'Damage Control', arrive: '09:05' },
      { day: '2026-12-12', crew: 'Damage Control', arrive: '07:50' }, { day: '2026-12-15', crew: 'Damage Control', arrive: '08:00' }] });
    const rows = onTime(d, 'Damage Control');
    expect(rows.map(r => r.score)).toEqual([10, 10, 0, -10]); // Saturday and future days left out
    expect(onTimeStreak(rows)).toBe(0);
    expect(onTimeStreak(rows.slice(0, 2))).toBe(2);
  });
  it('builds a text link that works on iPhone and Android', () => {
    expect(smsLink('+17575304060', 'Damage Control has room today. Any work?')).toBe('sms:+17575304060?&body=Damage%20Control%20has%20room%20today.%20Any%20work%3F');
  });
});
