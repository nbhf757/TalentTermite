import { describe, expect, it } from 'vitest';
import { crewMap, numberedMarks } from './crewMarks';
import { cleanMap, fitter } from '../../../supabase/functions/submit-proposal/crewmap';
import type { Section } from './footprint';

const house: Section = { id: 'a', label: 'Main house', areaType: 'crawlspace', includeInTotals: true,
  walls: [{ lengthFt: 40, dirDeg: 0 }, { lengthFt: 30, dirDeg: 90 }, { lengthFt: 40, dirDeg: 180 }, { lengthFt: 30, dirDeg: 270 }],
  marks: [
    { id: 'm1', kind: 'damage', pts: [{ x: 10, y: 5 }], note: 'cracked beam' },
    { id: 'm2', kind: 'drain', pts: [{ x: 0, y: 30 }] },                       // unfinished line: left out
    { id: 'm3', kind: 'drain', pts: [{ x: 0, y: 30 }, { x: 40, y: 30 }] },
  ] };
const garage: Section = { id: 'b', label: 'Garage', areaType: 'porch', includeInTotals: false, walls: [{ lengthFt: 20, dirDeg: 0 }],
  marks: [{ id: 'm4', kind: 'access', pts: [{ x: 45, y: 0 }] }] };

describe('crew marks', () => {
  it('numbers finished marks across sections', () => {
    expect(numberedMarks([house, garage]).map(m => [m.n, m.kind, m.section])).toEqual([[1, 'damage', 'Main house'], [2, 'drain', 'Main house'], [3, 'access', 'Garage']]);
  });
  it('no marks, no map', () => {
    expect(crewMap([{ ...house, marks: [] }], () => false)).toBeNull();
  });
  it('map carries outlines, labels and notes; the server keeps it inside its box', () => {
    const map = crewMap([house, garage], s => s.areaType === 'porch')!;
    expect(map.sections.map(s => [s.label, s.extra])).toEqual([['Main house', false], ['Garage', true]]);
    expect(map.marks[0]).toMatchObject({ n: 1, label: 'Damage', note: 'cracked beam' });
    const clean = cleanMap(JSON.parse(JSON.stringify(map)))!;
    expect(clean.marks).toHaveLength(3);
    const f = fitter(clean, { x: 40, y: 100, w: 532, h: 500 });
    for (const p of [...clean.sections.flatMap(s => s.pts), ...clean.marks.flatMap(m => m.pts)].map(f.at)) {
      expect(p.x).toBeGreaterThanOrEqual(40); expect(p.x).toBeLessThanOrEqual(572);
      expect(p.y).toBeGreaterThanOrEqual(100); expect(p.y).toBeLessThanOrEqual(600);
    }
    expect(cleanMap({ marks: [], sections: [] })).toBeNull();
    expect(cleanMap('junk')).toBeNull();
  });
});
