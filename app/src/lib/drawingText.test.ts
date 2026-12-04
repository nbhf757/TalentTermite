import { describe, expect, it } from 'vitest';
import { crewMap, productCounts, proposalPlan, resizeText, textExtent, textFtForHandle, TEXT_MAX_FT, TEXT_MIN_FT } from './crewMarks';
import { cleanPlan, fitter } from '../../../supabase/functions/submit-proposal/crewmap';
import type { Section } from './footprint';

// Nathan 2026-12-04: rep's notes show on the customer's drawing; reps can type text on the drawing, move it and resize it.
const s = (marks: Section['marks']): Section => ({ id: 'a', label: 'Main house', areaType: 'crawlspace', includeInTotals: true,
  walls: [{ lengthFt: 40, dirDeg: 0 }, { lengthFt: 30, dirDeg: 90 }, { lengthFt: 40, dirDeg: 180 }, { lengthFt: 30, dirDeg: 270 }], marks });

describe('notes and text on the drawing', () => {
  it('customer copy keeps the rep notes', () => {
    const plan = proposalPlan([s([{ id: '1', kind: 'water', note: 'standing water 2 in', pts: [{ x: 5, y: 5 }] }, { id: '2', kind: 'pier', note: 'new pier by chimney', pts: [{ x: 9, y: 9 }] }])], () => false)!;
    expect(plan.marks.map(m => m.note)).toEqual(['standing water 2 in', 'new pier by chimney']);
  });
  it('typed text goes on both copies with its size, is not counted, and empty text is dropped', () => {
    const sec = s([{ id: 't', kind: 'text', note: 'Sump pit here\nwet corner ', textFt: 2, pts: [{ x: 10, y: 12 }] }, { id: 'e', kind: 'text', note: '  ', pts: [{ x: 1, y: 1 }] }]);
    const plan = proposalPlan([sec], () => false)!;
    expect(plan.marks).toEqual([expect.objectContaining({ n: 0, shape: 'text', note: 'Sump pit here\nwet corner', size: 2, pts: [{ x: 10, y: 12 }] })]);
    expect(crewMap([sec], () => false)!.marks).toHaveLength(1);
    expect(crewMap([s([{ id: 'e', kind: 'text', note: '', pts: [{ x: 1, y: 1 }] }])], () => false)).toBeNull();
    expect(productCounts([sec])).toEqual([]);
  });
  it('resizing keeps the top still and stays within limits', () => {
    const m = { pts: [{ x: 10, y: 12 }], note: 'Hello', textFt: 2 };
    expect(resizeText(m, 4)).toEqual({ textFt: 4, pts: [{ x: 10, y: 14 }] });
    expect(resizeText(m, 100).textFt).toBe(TEXT_MAX_FT);
    expect(resizeText(m, 0).textFt).toBe(TEXT_MIN_FT);
    // dragging the corner handle out to twice as wide doubles the size
    const c = textExtent(m).corner;
    expect(textFtForHandle(m, { x: 10 + (c.x - 10) * 2, y: c.y })).toBe(4);
  });
  it('server keeps text marks and fits them on the page', () => {
    const plan = cleanPlan({ sections: [{ label: 'x', extra: false, pts: [{ x: 0, y: 0 }, { x: 10, y: 0 }] }],
      marks: [{ n: 0, kind: 'text', label: '', color: '#111827', shape: 'text', pts: [{ x: 0, y: 2 }], note: 'A long note far to the right', section: 'x', size: 3 }] })!;
    expect(plan.marks[0]).toEqual(expect.objectContaining({ shape: 'text', size: 3 }));
    const f = fitter(plan, { x: 0, y: 0, w: 500, h: 300 });
    const right = f.at({ x: 28 * 3 * 0.55, y: 2 });
    expect(right.x).toBeLessThanOrEqual(500);
  });
});

describe('grid and scale', () => {
  it('picks a square size with about 8 to 16 squares across', async () => {
    const { gridStep } = await import('./crewMarks');
    const server = await import('../../../supabase/functions/submit-proposal/crewmap');
    expect([10, 30, 60, 150, 400].map(gridStep)).toEqual([1, 2, 5, 10, 50]);
    expect([10, 30, 60, 150, 400].map(server.gridStep)).toEqual([1, 2, 5, 10, 50]);
  });
  it('server maps page points back to feet', () => {
    const plan = cleanPlan({ sections: [{ label: 'x', extra: false, pts: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 30 }, { x: 0, y: 30 }] }], marks: [] })!;
    const f = fitter(plan, { x: 50, y: 100, w: 500, h: 300 });
    const back = f.toFt(f.at({ x: 12, y: 7 }));
    expect(back.x).toBeCloseTo(12); expect(back.y).toBeCloseTo(7);
  });
});
