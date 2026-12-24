import { describe, expect, it } from 'vitest';
import { chords, isInside, regionArea, without } from './region';
import { areaSf, vertices } from './footprint';
import { HOUSE_AND_ADDITION } from './crawl3d.fixtures';

const box = (x: number, y: number, w: number, h: number) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];

describe('floor area and inside checks', () => {
  it('counts an addition drawn in the same outline instead of taking it off', () => {
    const walls = HOUSE_AND_ADDITION.sections[0].walls;
    expect(areaSf(walls)).toBeCloseTo(42 * 22 + 16 * 14 + 42 * 12, 1);
    expect(regionArea([vertices(walls)])).toBeCloseTo(1652, 1);
  });
  it('counts overlapping sections once and knows which way out is', () => {
    expect(regionArea([box(0, 0, 10, 10), box(5, 0, 10, 10)])).toBeCloseTo(150);
    expect(isInside([box(0, 0, 10, 10)], { x: 5, y: 5 })).toBe(true);
    expect(isInside([box(0, 0, 10, 10)], { x: 12, y: 5 })).toBe(false);
  });
  it('runs joists wall to wall and cuts around marked ones', () => {
    expect(chords([box(0, 0, 10, 10), box(20, 0, 5, 10)], 'x', 5)).toEqual([[0, 10], [20, 25]]);
    expect(without([[0, 10]], [[2, 4]])).toEqual([[0, 2], [4, 10]]);
  });
});
