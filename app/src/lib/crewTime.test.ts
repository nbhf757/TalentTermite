import { describe, expect, it } from 'vitest';
import { driving, expectedHours, flagged, fmtMin, onSiteByCrew, pctOnSite, sum, workdays, type TimeData } from './crewTime';

const rules = { break_minutes: 30, flag_minutes: 20, day_onsite_hours: 6.5 };
const t: TimeData = {
  crew: 'Vanguard', from: '2026-12-01', to: '2026-12-14', rules, trucks: [], onsite: {},
  days: [
    { day: '2026-12-10', crew: 'Vanguard', trucks: 2, span: 1000, job: 700, approved: 0, break: 30, other: 70 },
    { day: '2026-12-11', crew: 'Vanguard', trucks: 2, span: 1000, job: 600, approved: 20, break: 20, other: 60 },
    { day: '2026-12-11', crew: 'Damage Control', trucks: 1, span: 500, job: 400, approved: 0, break: 30, other: 10 },
  ],
};

describe('truck time', () => {
  it('splits the day: driving is what stops do not cover', () => {
    expect(driving(t.days[1])).toBe(300);
    expect(pctOnSite(t.days[0])).toBe(0.7);
    expect(sum(t.days.slice(0, 2))).toEqual({ span: 2000, job: 1300, approved: 20, break: 50, other: 130 });
  });
  it('gives each crew its % on site for a period, for the leaderboard', () => {
    expect(onSiteByCrew(t, '2026-12-08', '2026-12-14')).toEqual({ Vanguard: 0.65, 'Damage Control': 0.8 });
    expect(onSiteByCrew(t, '2026-12-11', '2026-12-11').Vanguard).toBe(0.6);
  });
  it('lists the crew\'s workdays newest first', () => {
    expect(workdays(t).map(d => d.day)).toEqual(['2026-12-11', '2026-12-10']);
  });
  it('flags only long stops somewhere that is not a job, approved or the break', () => {
    expect(flagged({ start: '08:13', end: '08:41', minutes: 28, kind: 'other' }, rules)).toBe(true);
    expect(flagged({ start: '08:13', end: '08:25', minutes: 12, kind: 'other' }, rules)).toBe(false);
    expect(flagged({ start: '12:00', end: '12:40', minutes: 40, kind: 'other', break: 30 }, rules)).toBe(false);
    expect(flagged({ start: '12:00', end: '12:30', minutes: 30, kind: 'break', break: 30 }, rules)).toBe(false);
    expect(flagged({ start: '09:00', end: '15:00', minutes: 360, kind: 'job' }, rules)).toBe(false);
  });
  it('expects 6.5 hours on site for a 100-point day', () => {
    expect(expectedHours(100, rules)).toBe(6.5);
    expect(expectedHours(50, rules)).toBe(3.3);
    expect(fmtMin(45)).toBe('45m');
    expect(fmtMin(125)).toBe('2h 5m');
    expect(fmtMin(120)).toBe('2h');
  });
});

import { siteBar } from './crewTime';
describe('siteBar', () => {
  const tr = (day: string, truck: string, job: number, span = 600) => ({ day, truck, start: '07:00', end: '17:00', span, job, approved: 0, break: 30, other: 0, stops: null });
  const t = { crew: 'Vanguard', from: '', to: '', rules: { break_minutes: 30, flag_minutes: 20, day_onsite_hours: 6.5 }, days: [], onsite: {},
    trucks: [tr('2026-12-10', 'A', 300), tr('2026-12-10', 'B', 100), tr('2026-12-11', 'A', 400), tr('2026-12-15', 'A', 219, 330), tr('2026-12-15', 'B', 50)] };
  it('uses the busiest truck today, and averages earlier workdays', () =>
    expect(siteBar(t, '2026-12-15')).toEqual({ day: '2026-12-15', isToday: true, job: 219, driving: 330 - 219 - 30, goal: 390, avg: 350 }));
  it('falls back to the last workday before any GPS today', () => expect(siteBar(t, '2026-12-14')?.day).toBe('2026-12-11'));
  it('null with no GPS', () => expect(siteBar({ ...t, trucks: [] }, '2026-12-15')).toBeNull());
});

import { jobByHour, weekSite } from './crewTime';
describe('jobByHour / weekSite', () => {
  const td = { day: '2026-12-15', truck: 'A', start: '07:30', end: '15:00', span: 450, job: 255, approved: 0, break: 0, other: 0,
    stops: [{ start: '08:20', end: '11:25', minutes: 185, kind: 'job' as const }, { start: '11:40', end: '11:55', minutes: 15, kind: 'other' as const }, { start: '12:30', end: '13:40', minutes: 70, kind: 'job' as const }] };
  it('splits job stops across hours', () => {
    const h = jobByHour(td, 7, 14);
    expect(h.map(x => x.minutes)).toEqual([0, 40, 60, 60, 25, 30, 40, 0]);
  });
  it('week: busiest truck per weekday, null without GPS', () => {
    const t = { crew: 'V', from: '', to: '', rules: { break_minutes: 30, flag_minutes: 20, day_onsite_hours: 6.5 }, days: [], onsite: {},
      trucks: [{ ...td, day: '2026-12-14', job: 300 }, { ...td, day: '2026-12-14', truck: 'B', job: 100 }, td] };
    expect(weekSite(t, '2026-12-14').map(x => x.minutes)).toEqual([300, 255, null, null, null]);
  });
});

describe('pace and off-job stops (Nathan 2026-12-15)', () => {
  it('scores points per hour on site, so finishing early beats filling the day', async () => {
    const { pace, goalPace, offJobFromTime } = await import('./crewTime');
    expect(pace(100, 300)).toBe(20);       // 100 pts in 5 h
    expect(pace(100, 420)).toBe(14.3);     // same work in 7 h scores lower
    expect(pace(50, 10)).toBeNull();       // too little time on site to judge
    expect(goalPace(t)).toBe(15.4);        // 100 pts / 6.5 h
    // a crew split over two trucks is averaged, not charged twice
    expect(offJobFromTime(t).find(x => x.crew === 'Vanguard' && x.day === '2026-12-10')!.minutes).toBe(35);
  });
});
