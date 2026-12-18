import { describe, expect, it } from 'vitest';
import { addDays, ageDays, duration, followUpText, resendText, summarize, viewText, type OpenRow } from './openProposals';

const now = new Date('2026-11-24T12:00:00Z');
const row = (n: number, daysAgo: number, total: number): OpenRow => ({
  id: String(n), number: n, status: 'sent', total, brand: 'talent_foundation', client_ref: null,
  sent_at: new Date(now.getTime() - daysAgo * 86_400_000).toISOString(), updated_at: null,
  customer: 'C', address: '', rep: 'R', app_draft: null, sign_emailed_at: null, view_count: 0, last_viewed_at: null,
  view_seconds: 0, email: '', resend_count: 0, last_resent_at: null, follow_up_on: null, follow_up_note: null,
});

describe('open proposals', () => {
  it('counts age in whole days', () => {
    expect(ageDays(new Date(now.getTime() - 36 * 3_600_000).toISOString(), now)).toBe(1);
    expect(ageDays(null, now)).toBe(0);
  });

  it('sorts oldest first and flags ones open over 30 days', () => {
    const s = summarize([row(1, 3, 1000), row(2, 45, 2500.5), row(3, 31, 500), row(4, 30, 100)], now);
    expect(s.rows.map(r => r.number)).toEqual([2, 3, 4, 1]);
    expect(s.count).toBe(4);
    expect(s.value).toBe(4100.5);
    expect(s.stale).toBe(2);
  });
  it('shows whether the customer opened the emailed link', () => {
    expect(viewText({ sign_emailed_at: null, view_count: 0, last_viewed_at: null })).toBe('');
    expect(viewText({ sign_emailed_at: '2026-12-01T15:00:00Z', view_count: 0, last_viewed_at: null })).toBe('Not opened yet');
    expect(viewText({ sign_emailed_at: '2026-12-01T15:00:00Z', view_count: 3, last_viewed_at: '2026-12-04T14:05:00Z' })).toBe('Opened 3 times, last Dec 4, 9:05 AM');
  });

  it('adds time on screen when we have it', () => {
    expect(viewText({ sign_emailed_at: 'x', view_count: 2, last_viewed_at: '2026-12-04T14:05:00Z', view_seconds: 400 })).toBe('Opened 2 times, 7 min total, last Dec 4, 9:05 AM');
    expect(duration(45)).toBe('45 sec');
    expect(duration(4200)).toBe('1 hr 10 min');
    expect(duration(3600)).toBe('1 hr');
  });
  it('shows re-sends', () => {
    expect(resendText({ resend_count: 0, last_resent_at: null })).toBe('');
    expect(resendText({ resend_count: 2, last_resent_at: '2026-12-18T14:05:00Z' })).toBe('Re-sent 2 times, last Dec 18, 9:05 AM');
  });
  it('puts due follow-ups first and later ones last', () => {
    const due = { ...row(5, 2, 100), follow_up_on: '2026-11-24' };
    const later = { ...row(6, 50, 100), follow_up_on: '2026-12-24' };
    const s = summarize([row(1, 3, 1000), later, row(2, 45, 10), due], now);
    expect(s.rows.map(r => r.number)).toEqual([5, 2, 1, 6]);
    expect(s.due).toBe(1);
  });
  it('words follow-up dates', () => {
    expect(addDays('2026-12-18', 30)).toBe('2027-01-17');
    expect(followUpText('2027-01-17', '2026-12-18')).toBe('Follow up Sun, Jan 17');
    expect(followUpText('2026-12-18', '2026-12-18')).toBe('Follow up today');
    expect(followUpText('2026-12-10', '2026-12-18')).toBe('Follow up was due Thu, Dec 10');
  });
});
