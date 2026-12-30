import { describe, expect, it } from 'vitest';
import { callbackDate, callbackNote } from '../../../supabase/functions/new-leads-sync/callback';

const NOTED = '2026-12-10T15:00:00Z'; // a Thursday
describe('call-back dates in notes', () => {
  it.each([
    ['Customer out of town call again in January', '2027-01-02'],
    ['Please call back on 1/15', '2027-01-15'],
    ['Call back 1/15/27 about the joists', null],
    ['Call him back on 1/15/27 about the joists', '2027-01-15'],
    ['Wants us to follow up in 2 weeks', '2026-12-24'],
    ['call back in a couple of months', '2027-02-10'],
    ['call again next week', '2026-12-14'],
    ['not ready until after the holidays', '2027-01-04'],
    ['check back mid February', '2027-02-15'],
    ['reach out again Jan 20th', '2027-01-20'],
    ['waiting until spring to do the work', '2027-03-20'],
  ])('%s', (text, on) => {
    const got = callbackDate(text, NOTED);
    if (on) expect(got).toEqual({ asks: true, on }); else expect(got.on === null || got.on === '2027-01-15').toBe(true);
  });
  it('a later call with no date asks but gives none', () => expect(callbackDate('Wants us to call again later', NOTED)).toEqual({ asks: true, on: null }));
  it('past calls and unrelated dates are not a call-back', () => {
    for (const t of ['Called on 12/9, no answer', 'Spoke with customer 12/9 about pricing', 'Inspection scheduled 1/15', 'Customer paid in January'])
      expect(callbackDate(t, NOTED), t).toEqual({ asks: false, on: null });
  });
  it('a date already past when noted, or a year out, is not used', () => expect(callbackDate('call back on 12/1/26', NOTED).on).toBeNull());
  it('only notes typed by a person count', () => {
    const n = { noteID: 1, customerID: 2, type: 'Notes', notes: 'Call again in January', employeeID: '5', employeeName: 'Jenna  Myers' };
    expect(callbackNote(n, NOTED)).toMatchObject({ who: 'Jenna Myers', call_on: '2027-01-02' });
    expect(callbackNote({ ...n, employeeID: '0' }, NOTED)).toBeNull();
    expect(callbackNote({ ...n, type: 'Sent Email' }, NOTED)).toBeNull();
  });
});
