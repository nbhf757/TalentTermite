import { describe, expect, it } from 'vitest';
import { dehuEmail, greetingName, longDate } from '../../../supabase/functions/dehu-install-email/email';

describe('dehumidifier install email', () => {
  it('greets people by first name and skips addresses and companies', () => {
    expect(greetingName('Eric Darringer')).toBe('Eric');
    expect(greetingName('Jordan & Hannah Tyrrell')).toBe('Jordan & Hannah');
    expect(greetingName('PATRICK AND GRACE LEECH')).toBe('Patrick and Grace');
    expect(greetingName('23451 111 77th St')).toBeNull();
    expect(greetingName('HomeHeroPro')).toBeNull();
    expect(greetingName('')).toBeNull();
  });

  it('has the warranty steps, install date, programs, prices, contact options and Lindsey', () => {
    const m = dehuEmail({ name: 'Eric Darringer', installDay: '2026-12-03', manualUrl: 'https://x/manual.pdf' });
    expect(longDate('2026-12-03')).toBe('December 3, 2026');
    expect(m.subject).not.toContain('[TEST]');
    for (const s of ['Hi Eric,', 'December 3, 2026', 'aprilaire.com/warranty', 'Homeowner', 'Talent Termite LLC', 'https://x/manual.pdf',
      'Talent Plus', '$50', 'Talent Premium', '$89', 'Sentricon', '$729', '$30/month', 'Mosquito',
      'https://www.talenttermite.com/contact-us', 'tel:+17575304060', '(757) 530-4060', 'reply to this email', 'Lindsey Dye'])
      expect(m.html).toContain(s);
    expect(m.text).toContain('Lindsey Dye');
  });

  it('marks test sends and escapes names', () => {
    const m = dehuEmail({ name: 'Bob <b>', installDay: '2026-12-03', manualUrl: 'u', test: true });
    expect(m.subject.startsWith('[TEST]')).toBe(true);
    expect(m.html).not.toContain('<b>,');
  });
});
