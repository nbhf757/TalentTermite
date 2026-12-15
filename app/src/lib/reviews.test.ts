import { describe, expect, it } from 'vitest';
import { reviewText, shoutText, smsHref } from './reviews';

describe('review link text', () => {
  it('greets by first name and signs from the crew', () => {
    expect(reviewText('Fred', 'https://x/r?t=abc', 'the Sonic crew at Talent')).toMatch(/^Hi Fred, thanks .* https:\/\/x\/r\?t=abc - the Sonic crew at Talent$/);
    expect(reviewText(null, 'L', 'Dakota')).toMatch(/^Hi, thanks/);
    expect(smsHref('7575551234', 'a b')).toBe('sms:7575551234?&body=a%20b');
  });
  it('trims long comments on a word', () => {
    expect(shoutText({ day: 'd', kind: 'crew', who: 'Sonic', how: 'visit', stars: 5, first: 'Fred', comment: 'one two three four five six' }, 12))
      .toBe('★★★★★ review from Fred: “one two…”');
  });
});
