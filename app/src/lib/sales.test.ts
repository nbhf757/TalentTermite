import { describe, expect, it } from 'vitest';
import { isOpen, median, orderReps, periodRange, scoreReps, soldByMonth, teamRow, type Inspection, type Rep, type Sold } from './sales';

const rep = (id: string, team = 'homeowner'): Rep => ({ employee_id: id, name: `Rep ${id}`, team, sort: 1 });
const insp = (id: string, emp: string, day: string, won?: { on: string; v: number }, type = '31'): Inspection => ({
  appointment_id: id, day, employee_id: emp, customer_id: `c${id}`, type_id: type, won_sub: won ? `s${id}` : null, won_on: won?.on ?? null,
  won_value: won?.v ?? null, days_to_win: won ? Math.round((Date.parse(won.on) - Date.parse(day)) / 864e5) : null, customer_name: null, city: null });
const sale = (id: string, emp: string, on: string, value: number, cancelled = false): Sold => ({
  subscription_id: id, employee_id: emp, sold_on: on, service_type: 'General Service', value, initial_status: cancelled ? 'Cancelled' : 'Completed',
  last_completed: cancelled ? null : on, customer_name: null, city: null });

describe('sales scorecard', () => {
  it('builds period ranges', () => {
    expect(periodRange('mtd', '2026-12-13')).toEqual({ from: '2026-12-01', to: '2026-12-13' });
    expect(periodRange('last_month', '2026-12-13')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(periodRange('last_month', '2027-01-05')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(periodRange('ytd', '2026-12-13')).toEqual({ from: '2026-01-01', to: '2026-12-13' });
    expect(periodRange('last_12', '2026-12-13')).toEqual({ from: '2026-01-01', to: '2026-12-13' });
    expect(periodRange('last_12', '2026-05-02')).toEqual({ from: '2025-06-01', to: '2026-05-02' });
    expect(periodRange('last_90', '2026-12-13').from).toBe('2026-09-15');
  });
  it('keeps unsold inspections open for 90 days', () => {
    expect(isOpen(insp('1', 'a', '2026-12-01'), '2026-12-13')).toBe(true);
    expect(isOpen(insp('1', 'a', '2026-08-01'), '2026-12-13')).toBe(false);
    expect(isOpen(insp('1', 'a', '2026-12-01', { on: '2026-12-02', v: 100 }), '2026-12-13')).toBe(false);
  });
  it('medians', () => {
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 3, 10])).toBe(2.5);
  });
  it('scores a rep: close rate is won / inspections, cancelled sales flagged', () => {
    const ins = [
      insp('1', 'a', '2026-08-01', { on: '2026-08-11', v: 5000 }),
      insp('2', 'a', '2026-08-02'), // 90+ days, no sale: lost
      insp('3', 'a', '2026-12-10'), // still open
      insp('4', 'a', '2026-08-05', { on: '2026-08-07', v: 900 }, '75'),
    ];
    const sold = [sale('s1', 'a', '2026-08-11', 5000), sale('s2', 'a', '2026-08-20', 2000, true), sale('s3', 'b', '2026-08-20', 700)];
    const [r] = scoreReps([rep('a')], ins, sold, [{ employee_id: 'a', day: '2026-08-03' }, { employee_id: 'a', day: '2026-08-04', type_id: '1496' }, { employee_id: 'a', day: '2026-08-04', type_id: '4' }], { a: 2 }, '2026-12-13');
    expect(r).toMatchObject({ appts: 7, inspections: 4, foundation: 1, sitDowns: 1, wdis: 2, won: 2, open: 1, closeRate: 50, medianDays: 6,
      soldCount: 2, soldValue: 7000, avgSale: 3500, cancelledCount: 1, cancelledValue: 2000, upcoming: 2 });
  });
  it('counts annual inspections as appointments, once per home per day, and leaves close rate alone', () => {
    const v = (customer_id: string, type_id: string, employee_id = 'a') => ({ employee_id, day: '2026-12-03', type_id, customer_id });
    const ins = [insp('1', 'a', '2026-12-01', { on: '2026-12-02', v: 100 }), insp('2', 'a', '2026-12-01')];
    const rows = scoreReps([rep('a'), rep('b')], ins, [], [v('x', '1012'), v('x', '1497'), v('y', '1497'), v('z', '1499'), v('w', '1012', 'b')], {}, '2026-12-13');
    expect(rows[0]).toMatchObject({ appts: 5, annuals: 2, wdis: 1, inspections: 2, won: 1, closeRate: 50 });
    expect(teamRow(rows, ins, '2026-12-13')).toMatchObject({ appts: 6, annuals: 3, closeRate: 50 });
  });
  it('counts a job and a plan signed together as one sale', () => {
    const a = { ...sale('1', 'a', '2026-08-11', 5000), customer_id: 'c1' }; const b = { ...sale('2', 'a', '2026-08-11', 300), customer_id: 'c1' };
    const [r] = scoreReps([rep('a')], [], [a, b], [], {}, '2026-12-13');
    expect(r).toMatchObject({ soldCount: 1, soldValue: 5300, avgSale: 5300 });
  });
  it('adds quoted and open proposal dollars', () => {
    const q = (id: string, emp: string, amt: number, open: boolean) => ({ quote_id: id, source: 'arcsite', employee_id: emp, day: '2026-12-10', amount: amt, is_open: open });
    const [r] = scoreReps([rep('a')], [], [], [], {}, '2026-12-13', [q('1', 'a', 1000, true), q('2', 'a', 500, false), q('3', 'b', 9, true)], [q('1', 'a', 1000, true), q('4', 'a', 250, true)]);
    expect(r).toMatchObject({ quotedCount: 2, quotedValue: 1500, openValue: 1250 });
  });
  it('counts several options for one home as one quote, and still adds up every option', () => {
    const q = (id: string, home?: string) => ({ quote_id: id, source: 'app', employee_id: 'a', day: '2026-12-10', amount: 100, is_open: true, home });
    const [r] = scoreReps([rep('a')], [], [], [], {}, '2026-12-13', [q('1', 'h1'), q('2', 'h1'), q('3', 'h2'), q('4')]);
    expect(r).toMatchObject({ quotedCount: 3, quotedValue: 400 });
  });
  it('team row recomputes close rate from visits', () => {
    const ins = [insp('1', 'a', '2026-08-01', { on: '2026-08-02', v: 1 }), insp('2', 'b', '2026-08-01'), insp('3', 'b', '2026-08-01')];
    const rows = scoreReps([rep('a'), rep('b')], ins, [], [], {}, '2026-12-13');
    expect(teamRow(rows, ins, '2026-12-13')).toMatchObject({ inspections: 3, won: 1, closeRate: 33 });
  });
  it('sums sold $ by month, newest first, reps only', () => {
    const m = soldByMonth([rep('a'), rep('b')], [sale('1', 'a', '2026-11-03', 100), sale('2', 'b', '2026-11-20', 50), sale('3', 'a', '2026-12-01', 10), sale('4', 'z', '2026-12-01', 999)]);
    expect(m).toEqual([{ month: '2026-12', byRep: { a: 10 }, total: 10 }, { month: '2026-11', byRep: { a: 100, b: 50 }, total: 150 }]);
  });
});

describe('orderReps (John 2026-12-29)', () => {
  const r = (name: string, sort: number, soldValue: number) => ({ rep: { name, sort }, soldValue });
  it('lists reps by sold dollars on the month tabs', () => {
    const rows = [r('A', 1, 500), r('B', 2, 2000), r('C', 3, 0), r('D', 4, 2000)];
    expect(orderReps(rows, 'mtd').map(x => x.rep.name)).toEqual(['B', 'D', 'A', 'C']);
    expect(orderReps(rows, 'last_month').map(x => x.rep.name)).toEqual(['B', 'D', 'A', 'C']);
  });
  it('keeps the usual order on longer periods', () => {
    const rows = [r('A', 1, 500), r('B', 2, 2000)];
    expect(orderReps(rows, 'ytd').map(x => x.rep.name)).toEqual(['A', 'B']);
  });
});
