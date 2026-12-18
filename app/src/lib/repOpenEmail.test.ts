import { describe, expect, it } from 'vitest';
import { bucketOf, repEmail } from '../../../supabase/functions/rep-open-proposals/email';

describe('Monday open-proposals email (John 2026-12-18)', () => {
  it('buckets by age and totals', () => {
    expect([0, 30, 31, 60, 61, 90, 91].map(bucketOf)).toEqual(['30', '30', '60', '60', '90', '90', '90+']);
    const row = (age: number, amount: number) => ({ employee_id: '1', rep: 'Ricky Schmitt', email: 'r@x', source: 'app', customer: 'A & B', address: '1 Main', phone: null, amount, day: '2026-12-01', age_days: age });
    const m = repEmail('Ricky Schmitt', [row(5, 1000), row(45, 2500), row(100, 500)]);
    expect(m.subject).toBe('Your open proposals: 3 ($4,000)');
    expect(m.html).toContain('Good morning Ricky');
    expect(m.html).toContain('A &amp; B');
    expect(m.html).toContain('Over 90 days old: 1');
    expect(m.html).toContain('Sent by Claude for Nathan');
  });
});
