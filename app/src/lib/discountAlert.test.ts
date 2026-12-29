import { describe, expect, it } from 'vitest';
import { discountEmail } from '../../../supabase/functions/discount-alert/email';

const d = { number: 27, signed: false, pct: 15, amount: 150, subtotal: 1000, total: 850, military: true, approver: 'Ian Shiner', rep: 'Tyler Jackson', customer: 'Pat <b>', address: '1 Main St, Norfolk' };
describe('discount alert to John (Nathan 2026-12-23)', () => {
  it('says who, how much and who approved it', () => {
    const e = discountEmail(d);
    expect(e.subject).toBe('15% discount on proposal #27 (Tyler Jackson)');
    for (const t of ['15% ($150.00), includes military', '$850.00', 'Ian Shiner (picked by the rep)', 'Pat &lt;b&gt;', 'Not signed yet']) expect(e.html).toContain(t);
  });
  it('military 10% alone needs no approval', () => {
    expect(discountEmail({ ...d, pct: 10, approver: null }).html).toContain('Military discount, no approval needed');
    expect(discountEmail({ ...d, pct: 10, approver: null, military: false }).html).toContain('No approver on file');
  });
});
