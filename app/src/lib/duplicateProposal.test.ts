import { describe, expect, it } from 'vitest';
import { copyState, missingItems } from './duplicateProposal';

const saved = () => ({
  v: 1, brand: 'talent_pest', customer: { last_name: 'DeWalt', fr_customer_id: '77' }, sections: [{ id: 's1', walls: [{ lengthFt: 30 }] }],
  answers: { p1: { value: 'yes' } }, comments: 'Wet corner', client_ref: 'original-ref', signoff: { clientRef: 'original-ref' },
  work: { lines: [{ key: 'a', itemId: 'i1', qty: 2 }], discountPct: 12, approver: 'John Tessier', down: {}, topDownAck: true, repPhotos: [{ id: '1-1', note: 'Crack', path: 'u/1-1.jpg' }] },
});

describe('duplicate a proposal', () => {
  it('copies the customer, drawing, inspection, work and photos', () => {
    const s = saved(), c = copyState(s);
    expect(c).toMatchObject({ brand: 'talent_pest', customer: s.customer, sections: s.sections, answers: s.answers, comments: 'Wet corner' });
    expect(c.work).toMatchObject({ lines: s.work.lines, discountPct: 12, repPhotos: s.work.repPhotos });
  });
  it('never carries what ties it to the original, or the approval', () => {
    const c = copyState(saved());
    expect(JSON.stringify(c)).not.toContain('original-ref');
    expect(c.work).toMatchObject({ approver: '', topDownAck: false });
  });
  it('changing the copy leaves the original alone', () => {
    const s = saved(), c = copyState(s);
    c.work!.lines[0].qty = 9; (c.sections as { walls: { lengthFt: number }[] }[])[0].walls[0].lengthFt = 1;
    expect(s).toEqual(saved());
  });
  it('leaves out missing parts so the app fills in blanks', () => expect(Object.keys(copyState({ v: 1, brand: 'talent_pest' }))).toEqual(['brand']));
  it('counts items no longer in the price book', () => {
    expect(missingItems([{ itemId: 'a' }, { itemId: 'b' }], ['a'])).toBe(1);
    expect(missingItems([{ itemId: 'a' }], [])).toBe(0);
  });
});
