import { describe, expect, it } from 'vitest';
import { branchPoint, snapEnd, snapWall } from './DragDraw';

// Nathan 2026-12-14: draw any direction, and draw off existing corners and walls.
describe('any-angle walls', () => {
  it('keeps the angle the rep dragged, in whole degrees and whole feet', () => {
    expect(snapWall(20, 11.5, 'any')).toEqual({ lengthFt: 23, dirDeg: 30 });
  });
  it('lands on square or 45 when close to it', () => {
    expect(snapWall(30, 1.5, 'any')?.dirDeg).toBe(0);
    expect(snapWall(10, 10.6, 'any')?.dirDeg).toBe(45);
  });
  it('old true/false still mean 45 / square', () => {
    expect(snapWall(10, 10, true)?.dirDeg).toBe(45);
    expect(snapWall(30.4, 2.1, false)).toEqual({ lengthFt: 30, dirDeg: 0 });
  });
});

const house = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 30 }, { x: 0, y: 30 }, { x: 0, y: 0 }];
describe('starting off a corner or wall', () => {
  it('picks a nearby corner first', () => { expect(branchPoint({ x: 39.2, y: 30.6 }, [house], 2)).toEqual({ x: 40, y: 30 }); });
  it('else the nearest whole foot along a wall', () => { expect(branchPoint({ x: 12.4, y: 29.3 }, [house], 2)).toEqual({ x: 12, y: 30 }); });
  it('nothing when far from the house', () => { expect(branchPoint({ x: 20, y: 15 }, [house], 2)).toBeNull(); });
});

describe('ending on a corner or wall', () => {
  it('square mode stretches the wall to meet the house wall it was dragged to', () => {
    const r = snapEnd({ x: 10, y: 40 }, { lengthFt: 9, dirDeg: 270 }, 'square', [house], 2);
    expect(r.wall).toEqual({ lengthFt: 10, dirDeg: 270 });
    expect(r.at).toEqual({ x: 10, y: 30 });
  });
  it('any-angle mode aims at a nearby corner', () => {
    const r = snapEnd({ x: 50, y: 40 }, { lengthFt: 13, dirDeg: 225 }, 'any', [house], 2);
    expect(r.at).toEqual({ x: 40, y: 30 });
    expect(r.wall.dirDeg).toBe(225);
    expect(r.wall.lengthFt).toBeCloseTo(14.1, 1);
  });
  it('leaves the wall alone when nothing is near', () => {
    expect(snapEnd({ x: 60, y: 60 }, { lengthFt: 5, dirDeg: 0 }, 'square', [house], 2)).toEqual({ wall: { lengthFt: 5, dirDeg: 0 }, at: null });
  });
});

import { isPanWheel } from './DragDraw';
describe('computer wheel (John 2026-12-15)', () => {
  it('touchpad slides move, mouse wheel and pinch zoom', () => {
    expect(isPanWheel({ ctrlKey: false, deltaMode: 0, deltaX: 3, deltaY: 12 })).toBe(true);
    expect(isPanWheel({ ctrlKey: false, deltaMode: 0, deltaX: 0, deltaY: 100 })).toBe(false);
    expect(isPanWheel({ ctrlKey: true, deltaMode: 0, deltaX: 0, deltaY: 4 })).toBe(false);
    expect(isPanWheel({ ctrlKey: false, deltaMode: 1, deltaX: 0, deltaY: 3 })).toBe(false);
  });
});
