import { describe, expect, it } from 'vitest';
import { chords, isInside, regionArea, without } from './region';
import { areaSf, exteriorLf, vertices, type Section } from './footprint';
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
  it('does not make up a closing wall when the outline ends against its own wall', () => {
    const w = (t: string) => t.split(' ').map(q => { const [l, d] = q.split('@').map(Number); return { lengthFt: l, dirDeg: d }; });
    const stepped = w('23@0 16@90 35@180 10@270 12@0 6@270 23@0 44@90 45@180 28@270 10@0'); // 23 x 16 + 12 x 10 + 45 x 28
    expect(areaSf(stepped)).toBe(1748);
    expect(areaSf(w('20@0 12@90 20@180 12@270 1@0 16@270 17@0 16@90 2@0 30@90 20@180 18@270'))).toBe(20 * 30 + 17 * 16);
    expect(exteriorLf({ id: 'x', areaType: 'crawlspace', includeInTotals: true, walls: stepped } as Section)).toBe(2 * (45 + 44));
  });
  it('leaves the wall shared with an addition out of the exterior perimeter', () => {
    const s = HOUSE_AND_ADDITION.sections[0];
    expect(exteriorLf(s)).toBe(180);
    expect(exteriorLf({ ...s, overridePerimeterLf: 200 })).toBe(200); // what the rep typed stands
  });
  it('leaves plain, L-shaped and unfinished outlines alone', () => {
    const lf = (w: string) => exteriorLf({ id: 'x', areaType: 'crawlspace', includeInTotals: true, walls: w.split(' ').map(q => { const [l, d] = q.split('@').map(Number); return { lengthFt: l, dirDeg: d }; }) } as Section);
    expect(lf('40@0 25@90 40@180 25@270')).toBe(130);
    expect(lf('61@0 29@90 32@180 5@90 13@180 6@270 16@180 28@270')).toBe(190);
    expect(lf('32@270 17@0 41@90 11@180')).toBe(101);
    expect(lf('7@90 10@180')).toBe(17);
  });
  it('runs joists wall to wall and cuts around marked ones', () => {
    expect(chords([box(0, 0, 10, 10), box(20, 0, 5, 10)], 'x', 5)).toEqual([[0, 10], [20, 25]]);
    expect(without([[0, 10]], [[2, 4]])).toEqual([[0, 2], [4, 10]]);
  });
});
