import { describe, expect, it } from 'vitest';
import { byMonth, materialsCheck, sellersWithoutRate, needsMaterials, periodMonths, rankJobs, summarize, type MarginJob } from './jobMargin';

const job = (p: Partial<MarginJob>): MarginJob => ({
  job_key: Math.random().toString(36), customer_id: '1', customer_name: null, address: null, city: null, job_type: null, lead: null, work: null,
  revenue: 0, balance: 0, first_day: null, last_day: null, month: '2026-11-01', visits_billed: 1, reservices: 0, crews: null, crew_days: 1,
  crew_hours: 1, person_hours: 3, labor_cost: null, materials_source: null, material_cost: null, other_cost: 0, unreviewed_costs: 0,
  status: 'counted', labor_margin: 0, material_family: null, material_family_label: null, material_pct: null, ...p,
});

describe('periodMonths', () => {
  it('builds rolling windows ending this month', () => {
    expect(periodMonths('this', '2026-12-13')).toEqual(['2026-12-01']);
    expect(periodMonths('last', '2026-01-05')).toEqual(['2025-12-01']);
    expect(periodMonths('3m', '2026-12-13')).toEqual(['2026-10-01', '2026-11-01', '2026-12-01']);
    expect(periodMonths('ytd', '2026-03-02')).toEqual(['2026-01-01', '2026-02-01', '2026-03-01']);
    expect(periodMonths('12m', '2026-12-13')).toHaveLength(12);
  });
});

describe('summarize', () => {
  const jobs = [
    job({ revenue: 10000, labor_cost: 2000, material_cost: 1000, other_cost: 500 }),
    job({ revenue: 5000, labor_cost: 1000, material_cost: 0 }),
    job({ revenue: 8000, labor_cost: 900, status: 'no_materials' }),
    job({ revenue: 3000, status: 'no_labor' }),
    job({ revenue: 0, labor_cost: 300, status: 'no_charge' }),
    job({ revenue: 99999, labor_cost: 1, material_cost: 1, month: '2026-10-01' }),
  ];
  const s = summarize(jobs, ['2026-11-01']);
  it('counts only jobs with labor and materials, as % of their revenue', () => {
    expect(s.jobs).toBe(2);
    expect(s.revenue).toBe(15000);
    expect(s.margin).toBe(10500);
    expect(s.pct).toEqual({ margin: 70, materials: 6.7, labor: 20, other: 3.3, sales: 0 });
    expect(s.avgJob).toBe(7500);
  });
  it('reports what was left out and why', () => {
    expect(s.leftOutJobs).toBe(3);
    expect(s.leftOut.find(r => r.reason === 'no_materials')).toMatchObject({ jobs: 1, revenue: 8000 });
    expect(s.leftOut.find(r => r.reason === 'no_charge')).toMatchObject({ jobs: 1, labor: 300 });
  });
  it('labor-only margin covers every billed job with crew time', () => {
    expect(s.laborOnly).toEqual({ jobs: 3, revenue: 23000, labor: 3900, pct: 83 });
  });
  it('groups by month, newest first', () => {
    expect(byMonth(jobs).map(r => r.month)).toEqual(['2026-11-01', '2026-10-01']);
  });
});

describe('rankJobs', () => {
  const jobs = [
    job({ job_key: 'a', revenue: 1000, labor_cost: 100, material_cost: 100 }),
    job({ job_key: 'b', revenue: 1000, labor_cost: 900, material_cost: 300 }),
    job({ job_key: 'c', revenue: 2000, labor_cost: 200, status: 'no_materials' }),
    job({ job_key: 'd', revenue: 100, labor_cost: 0, material_cost: 0 }),
  ];
  it('ranks counted jobs by full margin and skips tiny ones', () => {
    const r = rankJobs(jobs, ['2026-11-01'], 'full');
    expect(r.best.map(j => j.job_key)).toEqual(['a', 'b']);
    expect(r.worst[0].job_key).toBe('b');
  });
  it('labor basis includes jobs still missing materials', () => {
    expect(rankJobs(jobs, ['2026-11-01'], 'labor').best[0].job_key).toBe('a');
    expect(rankJobs(jobs, ['2026-11-01'], 'labor').pool).toBe(3);
  });
  it('lists jobs needing materials, biggest first', () => {
    expect(needsMaterials(jobs, ['2026-11-01']).map(j => j.job_key)).toEqual(['c']);
  });
});

describe('estimated materials', () => {
  const jobs = [
    job({ job_key: 'e', revenue: 10000, labor_cost: 1500, material_cost: 2200, materials_source: 'estimate', material_family: 'encap_dehu', material_pct: 22 }),
    job({ job_key: 'h', revenue: 4000, labor_cost: 500, material_cost: 600, materials_source: 'hand' }),
    job({ job_key: 'o', revenue: 5000, labor_cost: 500, material_cost: 999, materials_source: 'estimate', month: '2026-10-01' }),
  ];
  it('counts estimated jobs and their materials separately', () => {
    const s = summarize(jobs, ['2026-11-01']);
    expect(s.jobs).toBe(2);
    expect(s.estimated).toEqual({ jobs: 1, materials: 2200 });
    expect(s.materials).toBe(2800);
  });
  it('puts estimated jobs on the review list so real costs can replace them', () => {
    expect(needsMaterials(jobs, ['2026-11-01']).map(j => j.job_key)).toEqual(['e']);
  });
  it('checks our materials against QuickBooks by month, newest first', () => {
    const r = materialsCheck(jobs, [{ month: '2026-10-01', supplies_materials: 2000, total_income: null }, { month: '2026-11-01', supplies_materials: 5600, total_income: null }]);
    expect(r.map(x => x.month)).toEqual(['2026-11-01', '2026-10-01']);
    expect(r[0]).toMatchObject({ estimated: 2200, known: 600, total: 2800, qbo: 5600, share: 50 });
  });
});

describe('sales cost', () => {
  const jobs = [
    job({ job_key: 's1', revenue: 10000, labor_cost: 1000, material_cost: 2000, commission_cost: 1200, rep_pay_cost: 400, sales_source: 'rate', sold_by: '10045', rep_name: 'Tyler Jackson' }),
    job({ job_key: 's2', revenue: 5000, labor_cost: 500, material_cost: 500, commission_cost: 0, rep_pay_cost: 0, sales_source: 'no_rate', sold_by: '10693', rep_name: 'Artie Arredondo' }),
    job({ job_key: 's3', revenue: 3000, labor_cost: 300, material_cost: 300, sales_source: 'no_rate', sold_by: '10693', rep_name: 'Artie Arredondo' }),
  ];
  it('takes commission and rep pay off the margin', () => {
    const s = summarize(jobs, ['2026-11-01']);
    expect(s.sales).toBe(1600);
    expect(s.commission).toBe(1200);
    expect(s.margin).toBe(18000 - 1800 - 2800 - 1600);
    expect(s.pct.sales).toBeCloseTo(8.9, 1);
    expect(s.noRate).toEqual({ jobs: 2, revenue: 8000 });
  });
  it('lists sellers with no rate, biggest first', () => {
    expect(sellersWithoutRate(jobs)).toEqual([{ sold_by: '10693', name: 'Artie Arredondo', jobs: 2, revenue: 8000 }]);
  });
});
