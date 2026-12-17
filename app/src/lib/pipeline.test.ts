import { describe, expect, it } from 'vitest';
import { defaultWeek, groupStages, kpis, stepState, waiting, weekGrid, weekStart, type Appt, type Job } from './pipeline';

const job = (p: Partial<Job>): Job => ({
  subscription_id: '1', customer_id: 'c', customer_name: 'A B', address: null, city: 'VB', service_type: 'General Service- Crawl', sold_date: '2026-12-01',
  value: 1000, fr_status: 'Pending', next_day: null, next_crew: null, next_tech: null, done_visits: 0, pending_visits: 0, last_done: null,
  invoice_total: null, balance: null, stage: 'unscheduled', steps_done: 1, ...p,
});
const appt = (p: Partial<Appt>): Appt => ({
  appointment_id: Math.random().toString(), day: '2026-12-14', status: 0, status_text: 'Pending', crew: 'Damage Control', crew_kind: 'crew', customer_name: 'Jo Smith',
  city: 'VB', est_value: 4000, is_reservice: false, is_initial: true, service_type: null, type_name: null, subscription_id: null, ...p,
});

describe('pipeline', () => {
  it('step chips follow the stage', () => {
    expect(stepState(job({}))).toEqual(['done', 'todo', 'todo', 'todo', 'todo']);
    expect(stepState(job({ stage: 'scheduled', next_day: '2026-12-15' }))).toEqual(['done', 'done', 'todo', 'todo', 'todo']);
    expect(stepState(job({ stage: 'unpaid', fr_status: 'Completed', invoice_total: 900, balance: 900 }))).toEqual(['done', 'done', 'done', 'done', 'doing']);
    expect(stepState(job({ stage: 'paid', fr_status: 'Completed', invoice_total: 900, balance: 0 }))).toEqual(['done', 'done', 'done', 'done', 'done']);
  });
  it('waiting days count from sold or from done', () => {
    expect(waiting(job({ sold_date: '2026-11-29' }), '2026-12-13')).toBe(14);
    expect(waiting(job({ stage: 'unpaid', last_done: '2026-12-03' }), '2026-12-13')).toBe(10);
    expect(waiting(job({ stage: 'scheduled' }), '2026-12-13')).toBeNull();
  });
  it('groups with totals; unpaid totals the balance', () => {
    const g = groupStages([job({ value: 500 }), job({ subscription_id: '2', value: 700 }), job({ subscription_id: '3', stage: 'unpaid', value: 2000, balance: 800 })], '2026-12-13');
    expect(g.find(x => x.stage === 'unscheduled')).toMatchObject({ count: 2, total: 1200 });
    expect(g.find(x => x.stage === 'unpaid')).toMatchObject({ count: 1, total: 800 });
  });
  it('kpis count crew $ for the next 14 days only', () => {
    const k = kpis([], [appt({}), appt({ day: '2027-01-20' }), appt({ crew_kind: 'pest', crew: 'Other' }), appt({ is_reservice: true, est_value: 0 })], '2026-12-13');
    expect(k.next14).toEqual({ count: 1, total: 4000 });
    expect(k.callbacks.count).toBe(1);
  });
  it('week grid puts crews by day and leaves out reschedules', () => {
    expect(weekStart('2026-12-17')).toBe('2026-12-14');
    const g = weekGrid([appt({}), appt({ status_text: 'Re-Scheduled', status: 3 }), appt({ crew: 'Other', crew_kind: 'pest', est_value: 150 })], '2026-12-14');
    expect(g.cells['Damage Control']['2026-12-14']).toHaveLength(1);
    expect(g.cells.Pest['2026-12-14']).toHaveLength(1);
    expect(defaultWeek('2026-12-13')).toBe('2026-12-14');
    expect(defaultWeek('2026-12-16')).toBe('2026-12-14');
    expect(g.dayTotal['2026-12-14']).toBe(4150);
  });
});

describe('calendar labels', () => {
  it('uses last name, street for address-named customers, email name', async () => {
    const { shortName } = await import('./pipeline');
    expect(shortName('Michael Augeri')).toBe('Augeri');
    expect(shortName('23851 507 Vaughans Ln')).toBe('Vaughans Ln');
    expect(shortName('mnn967@yahoo.com;')).toBe('mnn967');
    expect(shortName(null, 'Dehumidifier Maintenance')).toBe('Dehumidifier Maintenance');
  });
});
