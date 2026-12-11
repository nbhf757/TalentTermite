import { describe, expect, it } from 'vitest';
import { addCorner, corners, moveCorner, removeCorner } from './shapeEdit';
import { computeSection, type Section } from './footprint';
import { productCounts } from './crewMarks';

const box = (): Section => ({ id: 'a', label: 'Main house', areaType: 'crawlspace', includeInTotals: true,
  walls: [{ lengthFt: 40, dirDeg: 0 }, { lengthFt: 30, dirDeg: 90 }, { lengthFt: 40, dirDeg: 180 }, { lengthFt: 30, dirDeg: 270 }] });

describe('reshape by corners', () => {
  it('dragging a corner changes its two walls and the totals', () => {
    const s = moveCorner(box(), 2, { x: 50.2, y: 30.1 });   // bottom right out 10 ft
    expect(corners(s)).toHaveLength(4);
    const r = computeSection(s);
    expect(r.isClosed).toBe(true);
    expect(r.calcAreaSf).toBeCloseTo(1350, 0);
  });
  it('moving the first corner keeps the shape closed', () => {
    const s = moveCorner(box(), 0, { x: -10, y: 0 });
    expect(computeSection(s).isClosed).toBe(true);
    expect(computeSection(s).calcAreaSf).toBeCloseTo(1350, 0);
    expect(corners(s)[0]).toEqual({ x: -10, y: 0 });
  });
  it('add a corner mid-wall, pull it out for a bump-out, then remove it', () => {
    let s = addCorner(box(), 3);                              // left wall, corner at (0,15)
    expect(corners(s)).toHaveLength(5);
    s = moveCorner(s, 4, { x: -5, y: 15 });
    expect(computeSection(s).calcAreaSf).toBeCloseTo(1275, 0);          // 1200 + triangle 75
    s = removeCorner(s, 4);
    expect(computeSection(s).calcAreaSf).toBe(1200);
  });
  it('a hatched inaccessible area is counted, not taken off the sq ft', () => {
    const s: Section = { ...box(), marks: [{ id: 'x', kind: 'area', pts: [{ x: 0, y: 20 }, { x: 10, y: 30 }] }] };
    expect(computeSection(s).calcAreaSf).toBe(1200);
    expect(productCounts([s])).toEqual(['1 inaccessible area (100 sq ft)']);
  });
  it('counts products like ArcSite', () => {
    const p = (k: 'pier' | 'dehu', x: number) => ({ id: `${k}${x}`, kind: k, pts: [{ x, y: 5 }] });
    const s: Section = { ...box(), marks: [p('pier', 1), p('pier', 2), p('pier', 3), p('dehu', 4),
      { id: 'b1', kind: 'beam', pts: [{ x: 0, y: 15 }, { x: 40, y: 15 }], count: 12, size: '6x6x8' },
      { id: 'j1', kind: 'joist', pts: [{ x: 9, y: 9 }], count: 36, size: '2x8x16' },
      { id: 'e1', kind: 'exclusion', pts: [{ x: 0, y: 9 }], note: 'Seal rodent entry point' }] };
    expect(productCounts([s])).toEqual(['3 piers', '12 x 6x6x8 beams', '36 x 2x8x16 joists', '1 dehumidifier']);
  });
});
