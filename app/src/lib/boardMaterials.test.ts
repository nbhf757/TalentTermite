import { describe, expect, it } from 'vitest';
import { byDay, byWeek, gaps, hasAnything, sumMaterials, toJobMats, type JobMats } from './boardMaterials';

const job = (key: string, day: string, rows: [string, number][], extra: Partial<JobMats> = {}): JobMats => ({
  job_key: key, first_day: day, appointment_id: key, crew: 'Vanguard', customer_name: key, city: null, subscription_id: key, source: 'fieldroutes',
  rows: rows.map(([material, need]) => ({ material, unit: 'each', need, for_items: [], draft: false })), no_recipe: [], unsized: [], ...extra,
});

describe('board materials', () => {
  it('adds up across jobs and rounds up once, on the total', () => {
    const t = sumMaterials([job('a', '2026-12-15', [['Screws', 0.6]]), job('b', '2026-12-15', [['Screws', 0.6], ['Beam lumber', 3]])]);
    expect(t).toEqual([
      { material: 'Beam lumber', unit: 'each', need: 3, order: 3, jobs: 1, draft: false },
      { material: 'Screws', unit: 'each', need: 1.2, order: 2, jobs: 2, draft: false },
    ]);
  });
  it('never adds a unit for float noise', () => {
    expect(sumMaterials([job('a', '2026-12-15', [['X', 0.1], ['X', 0.2]]), job('b', '2026-12-15', [['X', 0.7]])])[0].order).toBe(1);
  });
  it('groups by start day and by week (Monday)', () => {
    const js = [job('a', '2026-12-15', [['X', 1]]), job('b', '2026-12-17', [['X', 2]]), job('c', '2026-12-22', [['X', 1]])];
    expect(byDay(js).map(d => [d.day, d.totals[0].order])).toEqual([['2026-12-15', 1], ['2026-12-17', 2], ['2026-12-22', 1]]);
    expect(byWeek(js).map(w => [w.monday, w.totals[0].order, w.jobs.length])).toEqual([['2026-12-14', 3, 2], ['2026-12-21', 1, 1]]);
  });
  it('lists what needs measuring or has no materials set up, with job counts', () => {
    const g = gaps([job('a', '2026-12-15', [], { unsized: ['Vapor barrier'], no_recipe: ['Piers'] }), job('b', '2026-12-15', [], { unsized: ['Vapor barrier'] })]);
    expect(g.unsized).toEqual([{ name: 'Vapor barrier', jobs: 2 }]);
    expect(g.noRecipe).toEqual([{ name: 'Piers', jobs: 1 }]);
  });
  it('skips jobs with nothing to show and cleans database rows', () => {
    expect(hasAnything(job('a', '2026-12-15', []))).toBe(false);
    const j = toJobMats({ job_key: '1', first_day: '2026-12-15', appointment_id: '1', crew: 'Damage Control', source: 'app',
      rows: [{ material: 'Pump', unit: 'each', need: '1', for_items: ['Sump'], draft: true }, { material: '', need: 2 }], no_recipe: null, unsized: ['Drain'] });
    expect(j.rows).toEqual([{ material: 'Pump', unit: 'each', need: 1, for_items: ['Sump'], draft: true }]);
    expect(j.source).toBe('app');
    expect(j.no_recipe).toEqual([]);
  });
});
