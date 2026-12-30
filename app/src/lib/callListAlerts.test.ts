import { describe, expect, it } from 'vitest';
import { alertEmail, type AlertRow } from '../../../supabase/functions/call-list-alerts/email';

const row = (x: Partial<AlertRow>): AlertRow => ({ key: '1', kind: 'no_call', deadline: '2027-01-12', rep: 'Sam Rep', customer: 'A & B', city: 'Norfolk', amount: '5200.00', phone: null, follow_up: null, last_call: null, sent: '2026-12-21', ...x });
describe('John’s follow-up alerts', () => {
  const m = alertEmail({ today: '2027-01-12', too_old_days: 21, waiting: { 'Sam Rep': 2 }, backlog: { 'Alex Rep': 9 },
    rows: [row({}), row({ key: '2', kind: 'date', follow_up: '2027-01-11', rep: 'Alex Rep' }), row({ key: '3', last_call: '2026-12-21', sent: '2026-12-01' })] });
  it('is one email, grouped by rep, with the reason', () => {
    expect(m.subject).toBe('3 customers not followed up on (Alex 1, Sam 2)');
    expect(m.html).toContain('A &amp; B');
    expect(m.html).toContain('Sent Dec 21, 22 days ago. No Podium call yet.');
    expect(m.html).toContain('Follow-up was due Jan 11. No Podium call since.');
    expect(m.html).toContain('Last call Dec 21, 22 days ago.');
  });
  it('counts earlier alerts and the backlog instead of listing them', () => {
    expect(m.html).toContain('earlier emails:</b> Sam Rep 2');
    expect(m.html).toContain('emails started:</b> Alex Rep 9');
    expect(m.html).toContain('Sent by Claude for Nathan');
  });
});
