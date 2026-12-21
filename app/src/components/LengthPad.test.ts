import { describe, expect, it } from 'vitest';
import { feetInches, padValue } from './LengthPad';
import { addCorner, moveCorner } from '../lib/shapeEdit';
import type { Section } from '../lib/footprint';

const box = (locked: boolean): Section => ({ id: 'a', areaType: 'crawlspace', includeInTotals: true,
  walls: [{ lengthFt: 40, dirDeg: 0, locked }, { lengthFt: 30, dirDeg: 90 }, { lengthFt: 40, dirDeg: 180 }, { lengthFt: 30, dirDeg: 270 }] });

describe('length keypad', () => {
  it('reads feet and inches', () => {
    expect(padValue('12', '6')).toBe(12.5);
    expect(padValue('12.25', '')).toBe(12.25);
    expect(padValue('', '')).toBeNull();
    expect(feetInches(12.5)).toBe(`12' 6"`);
    expect(feetInches(40)).toBe(`40'`);
  });
  it('a locked wall keeps its length when a corner beside it moves', () => {
    const moved = moveCorner(box(true), 1, { x: 45, y: 3 });
    expect(moved.walls[0].lengthFt).toBe(40);
    expect(moved.walls[0].locked).toBe(true);
    const free = moveCorner(box(false), 1, { x: 45, y: 3 });
    expect(free.walls[0].lengthFt).not.toBe(40);
  });
  it('splitting a wall drops its lock, others keep theirs', () => {
    const s = box(true); s.walls[2] = { ...s.walls[2], locked: true };
    const out = addCorner(s, 0);
    expect(out.walls.map(w => !!w.locked)).toEqual([false, false, false, true, false]);
  });
});
