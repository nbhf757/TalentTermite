import { describe, expect, it } from 'vitest';
import { isQuickPinch } from './gestures';
import { fillBetweenBeams } from './crewMarks';

describe('quick pinch', () => {
  it('fast and tight = fit the drawing; slow or small = ordinary zoom', () => {
    expect(isQuickPinch(1000, 0.4, 1200)).toBe(true);
    expect(isQuickPinch(1000, 0.4, 1600)).toBe(false);
    expect(isQuickPinch(1000, 0.8, 1200)).toBe(false);
  });
});

describe('fill joists between beams', () => {
  const beamA = { pts: [{ x: 0, y: 0 }, { x: 10, y: 0 }] };
  it('runs joists square to the beams, across the overlap, at the spacing', () => {
    const out = fillBetweenBeams(beamA, [{ pts: [{ x: 2, y: 8 }, { x: 20, y: 8 }] }, { pts: [{ x: 0, y: 20 }, { x: 10, y: 20 }] }], 2)!;
    expect(out.length).toBe(4); // overlap 2..10, first at 3 then 5, 7, 9
    expect(out[0]).toEqual([{ x: 3, y: 0 }, { x: 3, y: 8 }]);
    expect(out[3]).toEqual([{ x: 9, y: 0 }, { x: 9, y: 8 }]);
  });
  it('null with no parallel beam beside it', () => {
    expect(fillBetweenBeams(beamA, [{ pts: [{ x: 5, y: 2 }, { x: 5, y: 12 }] }], 2)).toBeNull();
    expect(fillBetweenBeams(beamA, [], 2)).toBeNull();
  });
});
