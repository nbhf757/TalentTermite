import { describe, expect, it } from 'vitest';
import { CREW_ITEMS, crewItemLabel, crewLeadLine, type CrewLeads } from './crewLeads';
import { FINDING_LABELS, leadEmail } from '../../../supabase/functions/pest-lead-alert/email';

describe('crew upsell leads', () => {
  it('the office email knows every item, with the same words', () => {
    for (const i of CREW_ITEMS) expect(FINDING_LABELS[i.key]).toBe(i.label);
    expect(new Set(CREW_ITEMS.map(i => i.key)).size).toBe(CREW_ITEMS.length);
    expect(crewItemLabel('other')).toBe('Other');
  });
  it('crew email says who and what the customer asked about', () => {
    const m = leadEmail({ source: 'crew', crew: 'Damage Control', tech_name: 'William Silva', customer_name: 'Regina McGowan',
      address: '2605 Chesapeake Ave', fr_customer_id: '1', spots: [], findings: ['u_dehu', 'u_gutters'], note: null, photos: [] }, 'https://x');
    expect(m.subject).toBe('Crew lead: Regina McGowan - Dehumidifier, Gutters or downspout extensions (William Silva)');
    expect(m.html).toContain('William Silva (Damage Control)');
    expect(m.html).toContain('interested in more work');
  });
  it('summary line', () => {
    const pay = { sets: 0, set_pay: 0, sold: 0, sales_credit: 0, sold_pay: 0, total: 0, toward_next: 2, set_size: 5 };
    const d: CrewLeads = { pay: { set_size: 5, set_pay: 50, credit_pct: 20, commission_pct: 10 }, month: pay, year: pay,
      recent: [{ id: 'a', at: '2026-12-18T20:00:00Z', findings: ['u_dehu'], status: 'new' }, { id: 'b', at: '2026-12-17T20:00:00Z', findings: ['u_wood'], status: 'new' }] };
    expect(crewLeadLine(d, '2026-12')).toBe('2 leads this month · 2 of 5 toward your next $50');
  });
});
