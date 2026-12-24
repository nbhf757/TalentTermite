import { describe, expect, it } from 'vitest';
import { prepByJob, prepDue, prepSummary, type PrepStep } from './prep';
import { jobNote, stepState } from './pipeline';

const step = (p: Partial<PrepStep>): PrepStep => ({
  subscription_id: '1', step: 'permit', label: 'Permit', sort: 3, owner_id: null, owner_name: null, applies: true, status: 'todo',
  auto: null, note: null, on_date: null, updated_by_name: null, updated_at: null, ...p,
});
const closing = step({ step: 'closing', label: 'Closing date', sort: 7 });

describe('prep steps', () => {
  it('counts only the steps the job needs, in order', () => {
    const m = prepByJob([step({ step: 'told', sort: 6 }), step({ step: 'deposit', sort: 1, status: 'done' }), step({ step: 'financing', sort: 2, applies: false })]);
    const s = prepSummary(m.get('1'));
    expect([s.done, s.total]).toEqual([1, 2]);
    expect(s.open.map(x => x.step)).toEqual(['told']);
    expect(prepSummary(undefined).total).toBe(0);
  });
  it('turns red within 3 days of the start, but never for a missing closing date', () => {
    expect(prepSummary([step({})], '2026-12-28', '2026-12-25').soon).toBe(true);
    expect(prepSummary([step({})], '2026-12-29', '2026-12-25').soon).toBe(false);
    expect(prepSummary([step({})], null, '2026-12-25').soon).toBe(false);
    expect(prepSummary([closing], '2026-12-28', '2026-12-25').soon).toBe(false);
  });
  it('counts booked jobs starting in 7 days with prep open', () => {
    const jobs = [
      { subscription_id: '1', stage: 'scheduled' as const, next_day: '2026-12-30' },
      { subscription_id: '2', stage: 'scheduled' as const, next_day: '2027-01-20' },
      { subscription_id: '3', stage: 'scheduled' as const, next_day: '2026-12-28' },
      { subscription_id: '4', stage: 'unscheduled' as const, next_day: null },
    ];
    const prep = prepByJob([step({}), step({ step: 'told', sort: 6 }), step({ subscription_id: '2' }), { ...closing, subscription_id: '3' }, step({ subscription_id: '4' })]);
    expect(prepDue(jobs, prep, '2026-12-25')).toEqual({ count: 1, steps: 2 });
  });
});

describe('jobs worked on standalone visits', () => {
  const base = { fr_status: 'Cancelled', invoice_total: null, balance: null, next_day: null };
  it('shows as done with a note, not as needing a date', () => {
    const j = { ...base, stage: 'unpaid' as const, flag: 'worked_not_closed' as const, worked_from: '2026-12-04', worked_to: '2026-12-17' };
    expect(stepState(j)).toEqual(['done', 'done', 'done', 'doing', 'todo']);
    expect(jobNote(j)).toBe("Crews worked Dec 4 to Dec 17, but the job's own visit was cancelled and no invoice shows in FieldRoutes.");
  });
  it('explains a cancelled visit and one never marked done', () => {
    expect(jobNote({ ...base, stage: 'unscheduled' })).toMatch(/visit was cancelled/);
    expect(jobNote({ ...base, stage: 'in_progress', fr_status: 'Pending', flag: 'visit_not_closed', not_closed_day: '2026-12-23' })).toMatch(/Dec 23 visit is not marked done/);
    expect(jobNote({ ...base, stage: 'unscheduled', fr_status: 'No Appointment' })).toBeNull();
  });
});
