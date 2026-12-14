import { describe, expect, it } from 'vitest';
import { cashTrend, distributions, monthSummaries, periodMonths, pnlFor, type BalanceRow, type PnlRow } from './owners';

const p = (month: string, section: string, account: string, amount: number, sort: number, kind: 'line' | 'total' = 'line'): PnlRow =>
  ({ month, section, account, amount, sort, kind });
const rows: PnlRow[] = [
  p('2026-10-01', 'Income', 'Home Services', 400, 1), p('2026-10-01', 'Summary', 'Total income', 500, 2, 'total'),
  p('2026-10-01', 'Summary', 'Gross profit', 300, 3, 'total'), p('2026-10-01', 'Summary', 'Total overhead', 200, 4, 'total'),
  p('2026-10-01', 'Summary', 'Operating profit', 100, 5, 'total'), p('2026-10-01', 'Summary', 'Net income', 90, 6, 'total'),
  p('2026-11-01', 'Income', 'Home Services', 600, 1), p('2026-11-01', 'Summary', 'Total income', 500, 2, 'total'),
  p('2026-11-01', 'Summary', 'Gross profit', 200, 3, 'total'), p('2026-11-01', 'Summary', 'Operating profit', -50, 5, 'total'),
  p('2026-12-01', 'Summary', 'Total income', 100, 2, 'total'),
];

describe('owners tab', () => {
  it('picks months for each period', () => {
    const m = ['2026-01-01', '2026-10-01', '2026-11-01', '2026-12-01'];
    expect(periodMonths('last', m, '2026-12-14')).toEqual(['2026-11-01']);
    expect(periodMonths('month', m, '2026-12-14')).toEqual(['2026-12-01']);
    expect(periodMonths('qtd', m, '2026-12-14')).toEqual(['2026-01-01', '2026-10-01', '2026-11-01']);
    expect(periodMonths('ytd', m, '2026-12-14')).toEqual(m);
  });
  it('sums a P&L over months with % of revenue, in order', () => {
    const l = pnlFor(rows, ['2026-10-01', '2026-11-01']);
    expect(l.map(x => x.account)).toEqual(['Home Services', 'Total income', 'Gross profit', 'Total overhead', 'Operating profit', 'Net income']);
    expect(l.find(x => x.account === 'Operating profit')).toMatchObject({ amount: 50, pctOfRevenue: 5 });
  });
  it('summarizes each month and marks the current one partial', () => {
    const s = monthSummaries(rows, '2026-12-14');
    expect(s[0]).toMatchObject({ revenue: 500, grossPct: 60, operating: 100, operatingPct: 20, netIncome: 90, partial: false });
    expect(s[2].partial).toBe(true);
  });
  it('takes the held Weston money out of cash from October on', () => {
    const b: BalanceRow[] = [
      { month: '2026-09-01', metric: 'bank', amount: 600, as_of: '2026-09-30' },
      { month: '2026-10-01', metric: 'bank', amount: 1100, as_of: '2026-10-31' },
      { month: '2026-10-01', metric: 'vehicle_loans', amount: 10, as_of: '2026-10-31' },
      { month: '2026-10-01', metric: 'notes_payable', amount: 20, as_of: '2026-10-31' },
    ];
    const c = cashTrend(b, 575);
    expect(c.map(x => x.operating)).toEqual([600, 525]);
    expect(c[1]).toMatchObject({ change: -75, debt: 30 });
  });
  it('turns year-to-date distributions into payments by month', () => {
    const b: BalanceRow[] = [
      { month: '2025-12-01', metric: 'distributions_ytd:A', amount: 99, as_of: '2025-12-31' },
      { month: '2026-01-01', metric: 'distributions_ytd:A', amount: 0, as_of: '2026-01-31' },
      { month: '2026-04-01', metric: 'distributions_ytd:A', amount: 30, as_of: '2026-04-30' },
      { month: '2026-05-01', metric: 'distributions_ytd:A', amount: 30, as_of: '2026-05-31' },
      { month: '2026-07-01', metric: 'distributions_ytd:A', amount: 80, as_of: '2026-07-31' },
    ];
    expect(distributions(b, '2026')).toEqual([{ partner: 'A', ytd: 80, byMonth: [{ month: '2026-04-01', amount: 30 }, { month: '2026-07-01', amount: 50 }] }]);
  });
});
