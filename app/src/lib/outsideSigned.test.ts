import { describe, expect, it, vi } from 'vitest';
import { checkOutside, isMailScanner, type OutsideReq } from '../../../supabase/functions/submit-proposal/outside';
import { signedEmail } from '../../../supabase/functions/submit-proposal/notify';
import { onFirstTouch } from './viewTimer';

const now = new Date('2026-12-23T15:00:00Z');
const req = (o: Partial<OutsideReq> = {}): OutsideReq => ({ action: 'record_signed', pdf: btoa('%PDF-1.7 signed'), signer: ' Pat  Smith ', signed_on: '2026-12-22', method: '', ...o });
const err = (o: Partial<OutsideReq>) => { const r = checkOutside(req(o), '2026-12-15T14:00:00Z', now); return 'error' in r ? r.error : ''; };

describe('signed outside the app', () => {
  it('takes a signed PDF, with the payment method optional', () => {
    const r = checkOutside(req(), '2026-12-15T14:00:00Z', now);
    expect(r).toMatchObject({ signer: 'Pat Smith', signedAt: '2026-12-22T17:00:00.000Z', method: '' });
  });
  it('never dates a signature in the future', () => {
    expect(checkOutside(req({ signed_on: '2026-12-23' }), null, now)).toMatchObject({ signedAt: now.toISOString() });
    expect(err({ signed_on: '2026-12-24' })).toContain('future');
  });
  it('refuses bad input', () => {
    expect(err({ signed_on: '2026-12-10' })).toContain('before this proposal');
    expect(err({ signed_on: '2026-02-31' })).toContain('Pick the date');
    expect(err({ signer: 'x' })).toContain('who signed');
    expect(err({ pdf: btoa('a photo') })).toContain('not a PDF');
    expect(err({ pdf: '***' })).toContain('Could not read');
    expect(err({ pdf: '' })).toContain('Add the signed PDF');
    expect(err({ method: 'bitcoin' })).toContain('pay');
  });
  it('the alert says it was signed outside the app and who recorded it', () => {
    const m = signedEmail({ number: 11, customer: 'Pat Smith', rep: 'Tyler', online: false, outside: { by: 'Lindsey' }, attached: false, payment: 'not chosen yet', total: 100, down: 0, outNames: [] });
    expect(m.html).toContain('outside the app');
    expect(m.html).toContain('Recorded by Lindsey');
    expect(m.html).not.toContain('in person');
    expect(m.html).toContain('too big to attach');
  });
});

describe('automatic opens', () => {
  it('spots the Microsoft scanners seen in the logs, not customers', () => {
    for (const ip of ['72.153.153.26', '72.152.84.156', '72.153.216.187', '135.232.20.49']) expect(isMailScanner(ip)).toBe(true);
    for (const ip of ['140.248.1.234', '72.151.1.1', '72.156.1.1', null, '2600:1700::1']) expect(isMailScanner(ip)).toBe(false);
  });
  it('counts only once, at the first tap', () => {
    const win = new EventTarget() as unknown as Window, run = vi.fn();
    onFirstTouch(run, win);
    win.dispatchEvent(new Event('scroll')); expect(run).not.toHaveBeenCalled();
    win.dispatchEvent(new Event('touchstart')); win.dispatchEvent(new Event('pointerdown'));
    expect(run).toHaveBeenCalledTimes(1);
  });
});
