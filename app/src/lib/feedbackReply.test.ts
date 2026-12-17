import { describe, expect, it } from 'vitest';
import { feedbackEmail, shouldSend, stageFor } from '../../../supabase/functions/feedback-reply/email';

const now = new Date('2026-12-16T22:00:00Z');
const row = (p: Partial<{ status: string; notified_status: string | null; response: string | null; created_at: string }>) =>
  ({ status: 'received', notified_status: null, response: null, created_at: '2026-12-16T21:00:00Z', ...p });

describe('"your suggestion was heard" emails', () => {
  it('maps statuses to emails', () => {
    expect(stageFor('received')).toBe('heard');
    expect(stageFor('needs_nathan')).toBe('working');
    expect(stageFor('shipped')).toBe('shipped');
    expect(stageFor('whatever')).toBeNull();
  });
  it('sends each step once, only forward, and waits for the written response', () => {
    expect(shouldSend(row({}), now)).toBe('heard');
    expect(shouldSend(row({ notified_status: 'heard' }), now)).toBeNull();
    expect(shouldSend(row({ status: 'in_progress', notified_status: 'heard' }), now)).toBeNull(); // no response yet
    expect(shouldSend(row({ status: 'in_progress', notified_status: 'heard', response: 'On it.' }), now)).toBe('working');
    expect(shouldSend(row({ status: 'shipped', notified_status: 'working', response: 'Done.' }), now)).toBe('shipped');
    expect(shouldSend(row({ status: 'in_progress', notified_status: 'shipped', response: 'x' }), now)).toBeNull();
    expect(shouldSend(row({ status: 'shipped', response: 'Done.' }), now)).toBe('shipped'); // straight to shipped
    expect(shouldSend(row({ created_at: '2026-10-01T00:00:00Z' }), now)).toBeNull(); // old notes left alone
  });
  it('quotes the note, uses the response, and signs it', () => {
    const m = feedbackEmail({ stage: 'shipped', firstName: 'Tyler', message: 'Let me save a <draft>', response: 'What we did: Save draft is at the bottom of every step.\n\nThe office can see it too.',
      screen: 'Drawing', logoUrl: 'https://x/icon-192.png', appUrl: 'https://x' });
    expect(m.subject).toBe('Your suggestion is live in the app');
    expect(m.html).toContain('Hi Tyler,');
    expect(m.html).toContain('&lt;draft&gt;');
    expect(m.html).toContain('What we did: Save draft');
    expect(m.html).toContain('Sent by Claude for Nathan');
    expect(feedbackEmail({ stage: 'heard', firstName: '', message: 'hi', response: null, screen: null, logoUrl: '', appUrl: '' }).html).toContain('Hi there,');
  });
});
