import { describe, expect, it } from 'vitest';
import { closeoutProblems, emptyCloseout, toRow, totalHours, type Closeout } from './closeout';

const filled = (): Closeout => ({
  ...emptyCloseout(),
  workers: [{ name: 'Nelson Clement', hours: '16' }, { name: 'Mike Johnson', hours: '14.5' }, { name: '', hours: '' }],
  days_on_site: '2',
  materials: [
    { material_id: 'm1', name: '10 mil roll', unit: 'roll', planned: 3, qty: '4' },
    { material_id: null, name: '', unit: 'each', planned: null, qty: '' },
  ],
});

describe('closeoutProblems', () => {
  it('accepts a filled close-out', () => expect(closeoutProblems(filled())).toEqual([]));
  it('needs at least one worker', () => expect(closeoutProblems(emptyCloseout())).toContain('Add everyone who worked on the job.'));
  it('needs hours for each named worker', () => {
    const c = filled(); c.workers[1].hours = '';
    expect(closeoutProblems(c)).toEqual(["Enter Mike Johnson's total hours on this job."]);
  });
  it('catches a duplicate person', () => {
    const c = filled(); c.workers[1].name = ' nelson clement';
    expect(closeoutProblems(c)).toContain('A person is listed twice.');
  });
  it('needs a reason for rework', () => {
    const c = filled(); c.rework = true;
    expect(closeoutProblems(c)).toEqual(['Say what was being fixed on the return trip.']);
  });
  it('rejects a non-number material amount', () => {
    const c = filled(); c.materials[0].qty = 'two';
    expect(closeoutProblems(c)).toEqual(['10 mil roll: amount used must be a number.']);
  });
});

describe('toRow', () => {
  it('drops blank rows and converts numbers', () => {
    const r = toRow('p1', filled());
    expect(totalHours(filled())).toBe(30.5);
    expect(r.workers).toEqual([{ name: 'Nelson Clement', hours: 16 }, { name: 'Mike Johnson', hours: 14.5 }]);
    expect(r.materials_used).toEqual([{ material_id: 'm1', name: '10 mil roll', unit: 'roll', qty: 4 }]);
    expect(r.days_on_site).toBe(2);
    expect(r.extra_hours).toBe(0);
    expect(r.rework_reason).toBeNull();
  });
});
