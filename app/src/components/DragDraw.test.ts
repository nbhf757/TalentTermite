import { describe, expect, it } from 'vitest';
import { addWall, boxFrom, closingWall, MIN_VIEW_FT, snapWall, viewFit } from './DragDraw';
import { perimeterLf } from '../lib/footprint';

describe('drag-to-draw snapping', () => {
  it('snaps a slightly crooked drag to a right angle and whole feet', () => {
    expect(snapWall(30.4, 2.1, false)).toEqual({ lengthFt: 30, dirDeg: 0 });
    expect(snapWall(-1.5, 19.6, false)).toEqual({ lengthFt: 20, dirDeg: 90 });
    expect(snapWall(-12.2, -0.8, false)).toEqual({ lengthFt: 12, dirDeg: 180 });
  });
  it('allows 45 degrees when turned on', () => {
    expect(snapWall(10, 10, true)?.dirDeg).toBe(45);
    expect(snapWall(10, 10, false)?.dirDeg === 0 || snapWall(10, 10, false)?.dirDeg === 90).toBe(true);
  });
  it('ignores tiny drags', () => { expect(snapWall(0.3, 0.1, false)).toBeNull(); });
  it('closes a rectangle missing its last wall', () => {
    expect(closingWall([{ lengthFt: 40, dirDeg: 0 }, { lengthFt: 30, dirDeg: 90 }, { lengthFt: 40, dirDeg: 180 }]))
      .toEqual({ lengthFt: 30, dirDeg: 270 });
    expect(closingWall([{ lengthFt: 40, dirDeg: 0 }, { lengthFt: 40, dirDeg: 180 }])).toBeNull();
  });
});

describe('overshoot and pull back (Nathan 2026-12-11)', () => {
  const east = { lengthFt: 40, dirDeg: 0 };
  it('shortens the last wall instead of double counting', () => {
    const w = addWall([east], { lengthFt: 5, dirDeg: 180 });
    expect(w).toEqual([{ lengthFt: 35, dirDeg: 0 }]);
    expect(perimeterLf(w)).toBe(35);
  });
  it('removes the wall when pulled all the way back, flips it when pulled past', () => {
    expect(addWall([east], { lengthFt: 40, dirDeg: 180 })).toEqual([]);
    expect(addWall([east], { lengthFt: 50, dirDeg: 180 })).toEqual([{ lengthFt: 10, dirDeg: 180 }]);
  });
  it('lengthens in the same direction and keeps real turns', () => {
    expect(addWall([east], { lengthFt: 6, dirDeg: 0 })).toEqual([{ lengthFt: 46, dirDeg: 0 }]);
    expect(addWall([east], { lengthFt: 20, dirDeg: 90 })).toEqual([east, { lengthFt: 20, dirDeg: 90 }]);
  });
});

describe('opening view (Nathan 2026-12-11)', () => {
  it('starts zoomed out far enough for a 50-60 ft wall, with room to the right and down', () => {
    const f = viewFit({ x: -6, y: -6, w: 22, h: 22 }, 340, 300);
    const vw = 340 / f.px, vh = 300 / f.px;
    expect((vw + vh) / 2).toBeGreaterThanOrEqual(MIN_VIEW_FT - 0.01);
    expect(Math.min(vw, vh)).toBeGreaterThan(60);
    expect(f.cx + vw / 2).toBeGreaterThan(60); // right edge of the view past 60 ft from the start corner
    expect(f.cy + vh / 2).toBeGreaterThan(60);
  });
  it('a wide, short canvas (sideways iPad) keeps a close view instead of zooming way out', () => {
    const f = viewFit({ x: -6, y: -6, w: 22, h: 22 }, 340, 152);
    expect(340 / f.px).toBeLessThan(115);
    expect(152 / f.px).toBeGreaterThan(45);
  });
  it('still fits a big drawing', () => {
    const f = viewFit({ x: 0, y: 0, w: 200, h: 100 }, 340, 300);
    expect(340 / f.px).toBeGreaterThanOrEqual(200);
  });
});

describe('Box tool (Nathan 2026-12-21)', () => {
  it('makes a whole-foot box from any two corners', () => {
    expect(boxFrom({ x: 0, y: 0 }, { x: 20.4, y: 11.6 })).toEqual({ at: { x: 0, y: 0 }, w: 20, h: 12 });
    expect(boxFrom({ x: 10, y: 10 }, { x: 2, y: 4 })).toEqual({ at: { x: 2, y: 4 }, w: 8, h: 6 });
    expect(boxFrom({ x: 0, y: 0 }, { x: 10, y: 0.2 })).toBeNull();
  });
});
