import { describe, expect, it } from 'vitest';
import { reviewText, shoutText, smsHref } from './reviews';

describe('review link text', () => {
  it('greets by first name and signs from the crew', () => {
    expect(reviewText({ first: 'Jose', link: 'https://x/r?t=abc', sender: 'Nelson', brand: 'Talent Foundation Solutions', team: 'Vanguard' }))
      .toBe('Hi Jose, this is Nelson with Talent Foundation Solutions. Thanks for having us out today! If we did a great job, would you leave us a quick Google review? It means a lot to my crew. https://x/r?t=abc');
    expect(reviewText({ first: null, link: 'L', sender: 'Dakota', brand: 'Talent Pest Control', team: null })).toMatch(/^Hi, this is Dakota with Talent Pest Control\. .* to me\. L$/);
    expect(reviewText({ first: 'Al', link: 'L', sender: null, brand: 'Talent Foundation Solutions', team: 'Damage Control' })).toMatch(/this is the Damage Control crew with/);
    expect(smsHref('7575551234', 'a b')).toBe('sms:7575551234?&body=a%20b');
  });
  it('trims long comments on a word', () => {
    expect(shoutText({ day: 'd', kind: 'crew', who: 'Damage Control', how: 'visit', stars: 5, first: 'Fred', comment: 'one two three four five six' }, 12))
      .toBe('★★★★★ review from Fred: “one two…”');
  });
});
