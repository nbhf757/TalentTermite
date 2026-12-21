import { describe, expect, it } from 'vitest';
import { extraIsDetached, newDetached, newSection } from './DrawingScreen';

const box = (w: number, d: number) => [{ lengthFt: w, dirDeg: 0 }, { lengthFt: d, dirDeg: 90 }, { lengthFt: w, dirDeg: 180 }, { lengthFt: d, dirDeg: 270 }];

describe('detached garage / shed (Nathan 2026-12-21)', () => {
  it('a new detached building is not crawl space, counts exterior, and sits beside the house', () => {
    const house = { ...newSection(1), walls: box(40, 30) };
    const g = newDetached([house]);
    expect(g).toMatchObject({ label: 'Detached garage', detached: true, includeInTotals: false, exterior: true, areaType: 'slab', origin: { x: 55, y: 0 } });
  });
  it('tells a detached garage on an assessor sketch from an attached one', () => {
    const house = box(40, 30);
    expect(extraIsDetached({ label: 'garage', kind: 'garage', width_ft: 20, depth_ft: 20, offset_x_ft: 40, offset_y_ft: 0 }, house)).toBe(false);
    expect(extraIsDetached({ label: 'garage', kind: 'garage', width_ft: 20, depth_ft: 20, offset_x_ft: 55, offset_y_ft: 0 }, house)).toBe(true);
    expect(extraIsDetached({ label: 'shed', kind: 'other', width_ft: 10, depth_ft: 10, offset_x_ft: 5, offset_y_ft: 45 }, house)).toBe(true);
    expect(extraIsDetached({ label: 'garage', kind: 'garage', width_ft: 20, depth_ft: 20 }, house)).toBe(false);
  });
});
