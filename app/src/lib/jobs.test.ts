import { describe, expect, it } from 'vitest';
import { jobFlags } from './jobs';

const c = (margin_pct: number | null) => ({ revenue: 1000, material_cost: 0, person_hours: 0, labor_cost: 0, other_cost: 0, total_cost: 0, margin: 0, margin_pct, complete: true, missing: [] });

describe('jobFlags', () => {
  it('flags margin under the threshold', () => {
    expect(jobFlags({ discount_pct: 0, costing: c(40) }, 45)).toEqual(['Margin 40% (under 45%)']);
    expect(jobFlags({ discount_pct: 0, costing: c(45) }, 45)).toEqual([]);
  });
  it('flags discounts over 5%', () => {
    expect(jobFlags({ discount_pct: 8, costing: c(60) }, 45)).toEqual(['8% discount']);
    expect(jobFlags({ discount_pct: 5, costing: null }, 45)).toEqual([]);
  });
});
