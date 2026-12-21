import { describe, expect, it } from 'vitest';
import { lensSpot, LENS_PX } from './Lens';

describe('lensSpot', () => {
  it('sits above the finger, centered', () => {
    expect(lensSpot({ x: 200, y: 300 }, { w: 400, h: 400 })).toEqual({ x: 200 - LENS_PX / 2, y: 300 - 40 - LENS_PX });
  });
  it('drops below the finger near the top and stays inside the box', () => {
    const s = lensSpot({ x: 5, y: 30 }, { w: 400, h: 400 });
    expect(s).toEqual({ x: 0, y: 70 });
  });
});
