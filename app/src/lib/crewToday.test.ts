import { describe, expect, it } from 'vitest';
import { cleanWeek, clockLine, loadList, navLink, todayJobs, weekRace } from './crewToday';
import type { Board, Day, Visit } from './crewGame';
import type { JobMats } from './boardMaterials';

const v = (p: Partial<Visit>): Visit => ({ id: 'x', day: '2026-12-15', crew: 'Vanguard', status: 0, points: 10, reservice: false, charged: false, ...p });
const day = (p: Partial<Day>): Day => ({ day: '2026-12-15', booked: 0, goal: 100, light: false, asked: false, onsiteHours: null, earned: 0, penalty: 0, net: 0, pct: 0, state: 'today', visits: [], callbacks: 0, rain: false, ...p });
const b = (crew: string, points: number): Board => ({ crew, points, goal: 100, pct: 0, prev: 0, streak: 0, callbacks: 0, onTime: 0 });

describe('todayJobs', () => {
  it('orders by start time and drops cancelled or rescheduled visits', () => {
    const jobs = todayJobs(day({ visits: [v({ id: 'b', start: '13:00:00' }), v({ id: 'gone', status: -2 }), v({ id: 'a', start: '08:00:00' }), v({ id: 'c', status: 1, start: '08:00:00', customer: 'Z' })] }));
    expect(jobs.map(j => j.id)).toEqual(['a', 'c', 'b']);
  });
  it('is empty with no day', () => expect(todayJobs(undefined)).toEqual([]));
});

describe('clockLine', () => {
  it('plain estimate before any GPS time', () => expect(clockLine(undefined, 3.5, false)).toEqual({ text: '⏱ About 3h 30m of work', tone: 'plain' }));
  it('beat the clock when finished early', () => expect(clockLine(170, 3.5, true)).toEqual({ text: '🏁 Beat the clock by 40 min', tone: 'good' }));
  it('over the clock when finished late', () => expect(clockLine(260, 3.5, true)?.tone).toBe('warn'));
  it('right on the clock within 5 minutes', () => expect(clockLine(212, 3.5, true)?.text).toBe('🏁 Right on the clock'));
  it('time so far while working', () => expect(clockLine(70, 3.5, false)?.text).toBe('⏱ 1h 10m in, 2h 20m left on the clock'));
  it('nothing for a job with no points', () => expect(clockLine(50, 0, true)).toBeNull());
  it('no clock on jobs under half an hour', () => expect(clockLine(14, 0.1, true)).toBeNull());
});

describe('weekRace', () => {
  it('leader', () => expect(weekRace([b('Vanguard', 250), b('Sonic', 200)], 'Vanguard')).toMatchObject({ place: '1st', medal: '🥇', text: 'Ahead of Sonic by 50 pts. Keep it.' }));
  it('chasing within a day', () => expect(weekRace([b('Sonic', 250), b('Vanguard', 200)], 'Vanguard')?.text).toBe('50 pts behind Sonic. One good day catches them.'));
  it('no medal at zero points', () => expect(weekRace([b('Sonic', 0), b('Vanguard', 0)], 'Vanguard')?.medal).toBe(''));
  it('unknown crew', () => expect(weekRace([b('Sonic', 1)], 'X')).toBeNull());
});

describe('cleanWeek', () => {
  it('counts callbacks from Monday to today', () => {
    const days = [day({ day: '2026-12-11', callbacks: 1, penalty: 25 }), day({ day: '2026-12-14', callbacks: 1, penalty: 25 }), day({ day: '2026-12-16', callbacks: 1, penalty: 25 })];
    expect(cleanWeek(days, '2026-12-14', '2026-12-15')).toEqual({ clean: false, callbacks: 1, lost: 25 });
    expect(cleanWeek(days.slice(0, 1), '2026-12-14', '2026-12-15').clean).toBe(true);
  });
});

describe('loadList', () => {
  it('adds up materials and lists work to measure', () => {
    const j = (k: string, rows: JobMats['rows'], unsized: string[] = []): JobMats => ({ job_key: k, first_day: '2026-12-15', appointment_id: k, crew: 'Vanguard', customer_name: `C${k}`, city: null, subscription_id: '', source: 'fieldroutes', rows, no_recipe: [], unsized });
    const r = loadList([j('1', [{ material: 'Plywood', unit: 'sheet', need: 1.5, for_items: [], draft: true }], ['Vapor barrier']), j('2', [{ material: 'Plywood', unit: 'sheet', need: 1, for_items: [], draft: false }])]);
    expect(r.totals).toEqual([expect.objectContaining({ material: 'Plywood', need: 2.5, order: 3, jobs: 2 })]);
    expect(r.check).toEqual([{ item: 'Vapor barrier', customer: 'C1' }]);
    expect(r.draft).toBe(true);
  });
});

it('navLink encodes the address', () => expect(navLink('1 Main St, Norfolk')).toBe('https://www.google.com/maps/dir/?api=1&destination=1%20Main%20St%2C%20Norfolk'));

import { clockToday } from './crewToday';
describe('clockToday', () => {
  const jobs = [v({ id: 'a', points: 58 }), v({ id: 'b', points: 50 }), v({ id: 'c', points: 2 }), v({ id: 'd', points: 20, reservice: true })];
  it('adds up finished jobs with GPS time, skipping tiny jobs and callbacks', () =>
    expect(clockToday(jobs, { a: 205, b: 40, c: 30, d: 99 }, 6.5, x => x.id !== 'b')).toBe(Math.round(58 * 6.5 / 100 * 60 - 205)));
  it('null with nothing finished', () => expect(clockToday(jobs, {}, 6.5, () => true)).toBeNull());
});
