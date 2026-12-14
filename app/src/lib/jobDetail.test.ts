import { describe, expect, it } from 'vitest';
import { jobLines, visitNotes } from './jobDetail';

describe('job detail', () => {
  it('turns FieldRoutes add-ons into lines, keeping the discount', () => {
    const l = jobLines([{ description: 'Beam Install ', quantity: '2', amount: '0.00', category: 'Repairs' }, { description: 'Discount', quantity: '1', amount: '-1866.29', category: 'Discount' }]);
    expect(l).toEqual([{ description: 'Beam Install', quantity: 2, amount: 0, category: 'Repairs' }, { description: 'Discount', quantity: 1, amount: -1866.29, category: 'Discount' }]);
    expect(jobLines(null)).toEqual([]);
  });
  it('keeps only notes with text and drops repeats', () => {
    expect(visitNotes({ appointmentNotes: 'Scope', officeNotes: '', notes: 'Scope' })).toEqual([{ label: 'Appointment notes', text: 'Scope' }]);
    expect(visitNotes(null)).toEqual([]);
  });
});
