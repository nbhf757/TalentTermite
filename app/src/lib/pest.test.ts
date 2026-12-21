import { describe, expect, it } from 'vitest';
import { FINDINGS, boardRange, findingLabel, findingsFor, leadFunnel, ordinal, promptStops, rankText, type Lead } from './pest';
import { FINDING_LABELS } from '../../../supabase/functions/pest-lead-alert/email';
import { startView, tabsFor } from './nav';

describe('pest techs', () => {
  it('has prompts for crawl, attic and outside, and the email knows every one', () => {
    expect(findingsFor('crawl').length).toBeGreaterThanOrEqual(6);
    expect(findingsFor('attic').length).toBeGreaterThan(0);
    expect(findingsFor('outside').length).toBeGreaterThan(0);
    for (const f of FINDINGS) expect(FINDING_LABELS[f.key]).toBe(f.label);
    expect(new Set(FINDINGS.map(f => f.key)).size).toBe(FINDINGS.length);
    expect(findingLabel('other')).toBe('Other');
  });

  it('ranks read naturally', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
    expect(rankText(2, 6)).toBe('2nd of 6');
  });

  it('prompts only homes that have no lead yet', () => {
    const s = [
      { id: '1', status: 1, prompt: true }, { id: '2', status: 0, prompt: false }, { id: '3', status: 0, prompt: true, leads: 1 },
    ];
    expect(promptStops(s).map(x => x.id)).toEqual(['1']);
  });

  it('builds week, month and last month ranges', () => {
    expect(boardRange('week', '2026-12-17')).toEqual({ from: '2026-12-14', to: '2026-12-17' });
    expect(boardRange('week', '2026-12-14')).toEqual({ from: '2026-12-14', to: '2026-12-14' });
    expect(boardRange('month', '2026-12-17')).toEqual({ from: '2026-12-01', to: '2026-12-17' });
    expect(boardRange('last_month', '2027-01-05')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('counts the lead funnel', () => {
    const l = (status: Lead['status'], sold_amount: number | null = null) => ({ status, sold_amount } as Lead);
    expect(leadFunnel([l('new'), l('booked'), l('sold', 6500), l('sold', 1200), l('no_sale')]))
      .toEqual({ total: 5, new: 1, booked: 1, sold: 2, no_sale: 1, closed: 0, sold_amount: 7700 });
    // Lindsey (Dec 17): "doesn't count" closes the lead: off New and Open
    const off = { ...l('new'), counts: false };
    expect(leadFunnel([l('new'), off])).toMatchObject({ total: 2, new: 1, closed: 1 });
  });

  it('gives the office a Pest tab and opens pest logins on their page', () => {
    expect(tabsFor('office').some(t => t.view === 'pest')).toBe(true);
    expect(tabsFor('rep').some(t => t.view === 'pest')).toBe(false);
    expect(startView('pest', null)).toBe('pest');
  });
});

describe('referral pay text', () => {
  it('states the rule and progress', async () => {
    const { payRuleText, towardNextText, money } = await import('./pest');
    const rules = { set_size: 5, set_pay: 50, credit_pct: 20, commission_pct: 10 };
    expect(payRuleText(rules)).toBe('$50 for every 5 new leads, plus 10% of your 20% sales credit when one sells');
    expect(towardNextText({ sets: 1, set_pay: 50, sold: 0, sales_credit: 0, sold_pay: 0, total: 50, toward_next: 3, set_size: 5 }, rules)).toBe('3 of 5 toward your next $50');
    expect(money(1250)).toBe('$1,250');
  });
});

describe('payTotals', () => {
  it('adds up leads, earned and owed across techs', async () => {
    const { payTotals } = await import('./pest');
    const row = (o: Partial<import('./pest').PayRow>) => ({ tech: 'x', sent: 0, counted: 0, not_counted: 0, booked: 0, sets: 0, set_pay: 0,
      sold: 0, sales_credit: 0, sold_pay: 0, earned: 0, toward_next: 0, earned_to_date: 0, paid_to_date: 0, owed: 0, last_paid: null, ...o });
    expect(payTotals([row({ sent: 6, counted: 5, earned: 50, owed: 250 }), row({ sent: 2, counted: 1, sold: 1, earned: 200, owed: 0 })]))
      .toEqual({ sent: 8, counted: 6, sold: 1, earned: 250, owed: 250 });
  });
});
