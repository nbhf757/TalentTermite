import { describe, expect, it } from 'vitest';
import { signedEmail, viewEmail } from '../../../supabase/functions/submit-proposal/notify';

describe('proposal emails to staff', () => {
  it('tells the rep the customer opened it', () => {
    const c = { first_name: 'Pat', last_name: 'Smith', phone: '757-555-0100', address: '12 Oak St' };
    expect(viewEmail(41, c, 6075, 1).subject).toBe('Pat Smith opened their proposal (#41)');
    const again = viewEmail(41, c, 6075, 3);
    expect(again.subject).toBe('Pat Smith opened their proposal again (#41)');
    expect(again.html).toContain('3 times so far');
    expect(again.html).toContain('757-555-0100');
  });

  it('signed alert says how and what was left out', () => {
    const base = { number: 41, customer: 'Pat <Smith>', rep: 'Tyler Jacson', payment: 'Check or cash', total: 6075, down: 1518.75, outNames: [] };
    const inPerson = signedEmail({ ...base, online: false });
    expect(inPerson.subject).toBe('SIGNED - proposal #41 (Pat <Smith>)');
    expect(inPerson.html).toContain('in person with Tyler Jacson');
    expect(inPerson.html).toContain('Pat &lt;Smith&gt;');
    expect(inPerson.html).toContain('$1,518.75 down');
    const online = signedEmail({ ...base, online: true, outNames: ['Termite Protection Package'] });
    expect(online.subject).toContain('SIGNED online');
    expect(online.html).toContain('Left out for now');
  });
});
