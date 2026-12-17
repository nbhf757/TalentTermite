import { describe, expect, it } from 'vitest';
import { BARNETT_SERVICES, UNATTRIBUTED, leadPeriodRange, spendByChannel, summarizeLeads, type LeadRow, type SpendRow } from './leads';

const lead = (id: string, channel: string, added: string, o: Partial<LeadRow> = {}): LeadRow => ({
  customer_id: id, added_on: added, source: channel, channel, name: `Lead ${id}`, city: 'Virginia Beach', zip: null, commercial: false, status: '1',
  booked_on: null, booked_type: null, quoted_on: null, quoted_amount: null, sold_on: null, sold_value: 0, sold_count: 0, ...o,
});
const spend = (month: string, channel: string, amount: number, how: SpendRow['how'] = 'qbo'): SpendRow => ({ month, channel, amount, how, note: null });

describe('leadPeriodRange', () => {
  it('uses whole months', () => {
    expect(leadPeriodRange('this_month', '2026-12-16')).toEqual({ from: '2026-12-01', to: '2026-12-16' });
    expect(leadPeriodRange('last_month', '2026-12-16')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(leadPeriodRange('last_3', '2026-12-16')).toEqual({ from: '2026-10-01', to: '2026-12-16' });
    expect(leadPeriodRange('last_6', '2026-12-16')).toEqual({ from: '2026-07-01', to: '2026-12-16' });
    expect(leadPeriodRange('ytd', '2026-12-16')).toEqual({ from: '2026-01-01', to: '2026-12-16' });
    expect(leadPeriodRange('last_month', '2027-01-05')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });
});

describe('spendByChannel', () => {
  it('sums the months in range and prices per-lead rows by leads delivered', () => {
    const leads = [lead('1', 'LeadLaunch', '2026-12-08'), lead('2', 'LeadLaunch', '2026-12-09'), lead('3', 'LeadLaunch', '2026-11-20')];
    const s = spendByChannel([spend('2026-12-01', 'LeadLaunch', 250, 'per_lead'), spend('2026-11-01', 'Facebook', 900), spend('2026-10-01', 'Facebook', 500)], leads, '2026-11-01', '2026-12-16');
    expect(s.get('LeadLaunch')).toBe(500);
    expect(s.get('Facebook')).toBe(900);
  });
});

describe('summarizeLeads', () => {
  const leads = [
    lead('1', 'Facebook', '2026-11-02', { booked_on: '2026-11-05', quoted_on: '2026-11-05', sold_on: '2026-11-12', sold_value: 4000, sold_count: 1 }),
    lead('2', 'Facebook', '2026-11-03', { booked_on: '2026-11-06' }),
    lead('3', 'Facebook', '2026-11-04'),
    lead('4', 'Facebook', '2026-11-05'),
    lead('5', 'Real estate agents', '2026-11-10', { booked_on: '2026-11-11', sold_on: '2026-11-11', sold_value: 175, sold_count: 1 }),
    lead('6', 'Facebook', '2026-10-30'),
  ];
  const sp = [spend('2026-11-01', 'Facebook', 1000), spend('2026-11-01', 'Website', 3000), spend('2026-11-01', UNATTRIBUTED, 500)];
  const out = summarizeLeads(leads, sp, '2026-11-01', '2026-11-30');

  it('counts each channel and its costs', () => {
    const fb = out.rows.find(r => r.channel === 'Facebook')!;
    expect(fb).toMatchObject({ leads: 4, booked: 2, quoted: 1, sold: 1, soldValue: 4000, bookRate: 50, soldPerLead: 25, soldPerQuoted: 100, daysToSale: 10, spend: 1000 });
    expect(fb.costPerLead).toBe(250);
    expect(fb.costPerBooked).toBe(500);
    expect(fb.costPerSale).toBe(1000);
    expect(fb.returnPerDollar).toBe(4);
  });

  it('shows paid channels with no leads, and channels with no spend as blank cost', () => {
    const web = out.rows.find(r => r.channel === 'Website')!;
    expect(web).toMatchObject({ leads: 0, spend: 3000, costPerLead: null, costPerSale: null, returnPerDollar: 0 });
    const re = out.rows.find(r => r.channel === 'Real estate agents')!;
    expect(re.spend).toBeNull();
    expect(re.costPerLead).toBeNull();
  });

  it('puts paid channels first, keeps unattributed spend out of the rows, and totals', () => {
    expect(out.rows.map(r => r.channel)).toEqual(['Website', 'Facebook', 'Real estate agents']);
    expect(out.rows.some(r => r.channel === UNATTRIBUTED)).toBe(false);
    expect(out.unattributed).toBe(500);
    expect(out.paidTotal).toMatchObject({ leads: 4, spend: 4000, soldValue: 4000 });
    expect(out.total).toMatchObject({ leads: 5, spend: 4500, sold: 2, soldValue: 4175 });
  });

  it("keeps Barnett's non-lead work out of source rows and paid totals, but in all sources", () => {
    const o = summarizeLeads(leads, [...sp, spend('2026-11-01', BARNETT_SERVICES, 2000)], '2026-11-01', '2026-11-30');
    expect(o.rows.some(r => r.channel === BARNETT_SERVICES)).toBe(false);
    expect(o.overhead).toEqual([{ channel: BARNETT_SERVICES, amount: 2000 }, { channel: UNATTRIBUTED, amount: 500 }]);
    expect(o.paidTotal.spend).toBe(4000);
    expect(o.total.spend).toBe(6500);
  });
});
