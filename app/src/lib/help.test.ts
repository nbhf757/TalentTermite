import { describe, expect, it } from 'vitest';
import { HELP, UPDATES, helpFor, unseenUpdates } from './help';

describe('help', () => {
  it('hides office and admin topics from reps', () => {
    const titles = helpFor('rep').flatMap(s => s.topics.map(t => t.title));
    expect(titles).toContain('Start a proposal from an appointment');
    expect(titles).not.toContain('Jobs');
    expect(titles).not.toContain('Who is who');
    expect(titles).not.toContain('Correct and re-issue');
  });
  it('shows admins everything', () => {
    const n = HELP.reduce((t, s) => t + s.topics.length, 0);
    expect(helpFor('admin').reduce((t, s) => t + s.topics.length, 0)).toBe(n);
  });
  it('finds topics by every word typed', () => {
    const r = helpFor('rep', 'down payment');
    expect(r.flatMap(s => s.topics.map(t => t.title))).toEqual(['Proposal and signing']);
    expect(helpFor('rep', 'zzzz')).toEqual([]);
  });
  it('shows updates newer than the last one seen', () => {
    expect(unseenUpdates('admin', null)).toHaveLength(UPDATES.length);
    expect(unseenUpdates('admin', UPDATES[0].id)).toEqual([]);
    // Role-limited updates (the job board) are hidden from reps.
    expect(unseenUpdates('rep', null).some(u => u.id === '2026-12-11')).toBe(false);
  });
  it('keeps updates newest first', () => {
    const ids = UPDATES.map(u => u.id);
    expect([...ids].sort().reverse()).toEqual(ids);
  });
});
