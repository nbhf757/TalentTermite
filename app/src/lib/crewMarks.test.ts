import { describe, expect, it } from 'vitest';
import { clampScale, isIconMark, crewMap, drawingProblems, placeLabels, repeatDir, repeatMark, duplicateMark, isStraightKind, straighten, joistText, kindInfo, lineMid, numberedMarks, productCounts, snapPoint, wallLabels, type Mark } from './crewMarks';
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
    expect(numberedMarks([house, garage]).map(m => [m.n, m.kind, m.section])).toEqual([[1, 'damage', 'Main house'], [0, 'drain', 'Main house'], [2, 'access', 'Garage']]);
  });
  it('no marks, no map', () => {
    expect(crewMap([{ ...house, marks: [] }], () => false)).toBeNull();
  });
  it('map carries outlines, labels and notes; the server keeps it inside its box', () => {
    const map = crewMap([house, garage], s => s.areaType === 'porch')!;
    expect(map.sections.map(s => [s.label, s.extra])).toEqual([['Main house', false], ['Garage', true]]);
    expect(map.marks[0]).toMatchObject({ n: 1, label: 'Damage', note: 'cracked beam' });
    expect(map.joists).toBe('');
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

describe('joists', () => {
  it('count and size show on the mark and add up by size', () => {
    const s: Section = { ...house, marks: [
      { id: 'j1', kind: 'joist', pts: [{ x: 5, y: 5 }], count: 4, size: '2x8x12', note: 'sister' },
      { id: 'j2', kind: 'joist', pts: [{ x: 9, y: 5 }], count: 2, size: '2x8x12' },
      { id: 'j3', kind: 'joist', pts: [{ x: 9, y: 9 }], count: 1, size: '2x10x14' },
    ] };
    const map = crewMap([s], () => false)!;
    expect(map.marks[0].note).toBe('4 x 2x8x12 - sister');
    expect(map.joists).toBe('6 x 2x8x12, 1 x 2x10x14');
    expect(joistText({ count: 3 })).toBe('3 joists');
    expect(cleanMap(map)!.joists).toBe('6 x 2x8x12, 1 x 2x10x14');
  });
});

describe('crawl space door safeguard and wall dimensions', () => {
  const box = (areaType: 'crawlspace' | 'slab', marks: Mark[] = []) => ({ label: 'Main house', areaType, marks,
    walls: [{ lengthFt: 40, dirDeg: 0 }, { lengthFt: 30, dirDeg: 90 }, { lengthFt: 40, dirDeg: 180 }, { lengthFt: 30, dirDeg: 270 }] });
  it('needs a crawl space door on a drawn crawl space only', () => {
    expect(drawingProblems([box('crawlspace')])).toHaveLength(1);
    expect(drawingProblems([box('crawlspace', [{ id: 'd', kind: 'door', pts: [{ x: 0, y: 10 }] }])])).toEqual([]);
    expect(drawingProblems([box('crawlspace', [{ id: 'a', kind: 'access', pts: [{ x: 0, y: 10 }] }])])).toHaveLength(1);
    expect(drawingProblems([box('slab'), { ...box('crawlspace'), walls: [] }])).toEqual([]);
    // John 2026-12-15: one door for the drawing; an added crawl section doesn't need its own
    const door = [{ id: 'd', kind: 'door' as const, pts: [{ x: 0, y: 10 }] }];
    expect(drawingProblems([box('crawlspace', door), box('crawlspace')])).toEqual([]);
    expect(drawingProblems([box('crawlspace'), box('crawlspace', door)])).toEqual([]);
    expect(drawingProblems([box('crawlspace'), box('crawlspace')])).toHaveLength(1);
  });
  it('labels every wall in feet and inches, outside the shape', () => {
    const pts = [{ x: 0, y: 0 }, { x: 24.5, y: 0 }, { x: 24.5, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 0 }];
    const ls = wallLabels(pts);
    expect(ls.map(l => l.text)).toEqual([`24' 6"`, `10'`, `24' 6"`, `10'`]);
    expect([ls[0].ny, ls[1].nx, ls[2].ny, ls[3].nx]).toEqual([-1, 1, 1, -1]); // top up, right right, bottom down, left left
    expect(wallLabels([...pts].reverse()).map(l => [l.nx, l.ny].map(v => Math.round(v) + 0))).toEqual([[-1, 0], [0, 1], [1, 0], [0, -1]]);
  });
});

describe('damage type and vapor barrier thickness', () => {
  const s = (marks: Mark[]): Section => ({ id: 'a', label: 'Main', areaType: 'slab', includeInTotals: true, walls: [{ lengthFt: 10, dirDeg: 0 }, { lengthFt: 10, dirDeg: 90 }, { lengthFt: 10, dirDeg: 180 }, { lengthFt: 10, dirDeg: 270 }], marks });
  it('damage needs a type, and Other needs a note', () => {
    expect(drawingProblems([s([{ id: '1', kind: 'damage', pts: [{ x: 1, y: 1 }] }])])).toHaveLength(1);
    expect(drawingProblems([s([{ id: '1', kind: 'damage', size: 'Other', pts: [{ x: 1, y: 1 }] }])])).toHaveLength(1);
    expect(drawingProblems([s([{ id: '1', kind: 'damage', size: 'Termite damage', pts: [{ x: 1, y: 1 }] }])])).toEqual([]);
  });
  it('shows the damage type as the label and the vapor thickness in the counts', () => {
    const m = crewMap([s([{ id: '1', kind: 'damage', size: 'Termite damage', note: 'sill plate', pts: [{ x: 1, y: 1 }] }, { id: '2', kind: 'vapor', size: '45 mil', pts: [{ x: 2, y: 2 }] }])], () => false)!;
    expect(m.marks[0]).toMatchObject({ n: 1, label: 'Termite damage', note: 'sill plate' });
    expect(m.counts).toContain('Vapor barrier (45 mil)');
  });
});

describe('crawl space door mark', () => {
  it('is a plain bold Z: no legend number, not counted as a product', () => {
    expect(kindInfo('door').shape).toBe('z');
    const s = { label: 'Crawl', marks: [{ id: 'd', kind: 'door' as const, pts: [{ x: 0, y: 10 }] }] };
    expect(numberedMarks([s])[0].n).toBe(0);
    expect(productCounts([s])).toEqual([]);
  });
});

describe('drawing marks, Nathan 2026-12-11', () => {
  const pier: Mark = { id: 'p', kind: 'pier', pts: [{ x: 10, y: 10 }] };
  const beam: Mark = { id: 'b', kind: 'beam', pts: [{ x: 0, y: 20 }, { x: 20, y: 20 }] };
  it('a tap near a pier lands on the pier; near a beam lands on the beam', () => {
    expect(snapPoint({ x: 10.6, y: 9.5 }, [pier, beam], 1)).toEqual({ x: 10, y: 10 });
    expect(snapPoint({ x: 7.3, y: 20.6 }, [pier, beam], 1)).toEqual({ x: 7.3, y: 20 });
    expect(snapPoint({ x: 19.6, y: 20.4 }, [pier, beam], 1)).toEqual({ x: 20, y: 20 });
    expect(snapPoint({ x: 5, y: 5 }, [pier, beam], 1)).toEqual({ x: 5, y: 5 });
  });
  it('joists are lines with a J in the middle; old single-point joists still count', () => {
    expect(kindInfo('joist').shape).toBe('line');
    expect(lineMid([{ x: 0, y: 0 }, { x: 10, y: 0 }])).toEqual({ x: 5, y: 0 });
    const s = { marks: [{ id: 'j', kind: 'joist' as const, pts: [{ x: 1, y: 1 }], count: 2, size: '2x8x12' }, { id: 'j2', kind: 'joist' as const, pts: [{ x: 0, y: 0 }, { x: 0, y: 8 }], count: 3, size: '2x8x12' }] };
    expect(productCounts([s])).toEqual(['5 x 2x8x12 joists']);
  });
  it('icon size: icons only, 50-300%, carried to the crew map', () => {
    expect(clampScale(5)).toBe(3); expect(clampScale(0.1)).toBe(0.5); expect(clampScale(1.3)).toBe(1.25);
    expect(isIconMark({ kind: 'dehu', pts: [{ x: 0, y: 0 }] })).toBe(true);
    expect(isIconMark({ kind: 'beam', pts: [{ x: 0, y: 0 }, { x: 5, y: 0 }] })).toBe(false);
    expect(isIconMark({ kind: 'text', pts: [{ x: 0, y: 0 }] })).toBe(false);
    const s = { id: 's', label: 'Main', areaType: 'crawlspace' as const, walls: [], marks: [{ id: 'd', kind: 'dehu' as const, pts: [{ x: 1, y: 1 }], scale: 2 }, { id: 'p', kind: 'pier' as const, pts: [{ x: 2, y: 2 }] }] };
    const map = crewMap([s as never], () => false)!;
    expect(map.marks.find(m => m.kind === 'dehu')!.scale).toBe(2);
    expect(map.marks.find(m => m.kind === 'pier')!.scale).toBeUndefined();
  });
  it('exclusion: screen vents are counted, custom drip edge is totaled in feet', () => {
    expect(kindInfo('screen_vent').group).toBe('Exclusion');
    const s = { marks: [
      { id: 'v1', kind: 'screen_vent' as const, pts: [{ x: 1, y: 1 }] }, { id: 'v2', kind: 'screen_vent' as const, pts: [{ x: 5, y: 1 }] },
      { id: 'd1', kind: 'drip_edge' as const, pts: [{ x: 0, y: 0 }, { x: 30, y: 0 }] }, { id: 'd2', kind: 'drip_edge' as const, pts: [{ x: 0, y: 0 }, { x: 0, y: 12.4 }] }] };
    expect(productCounts([s])).toEqual(['2 screen vents', 'Custom drip edge (42 ft)']);
  });
  it('Sentricon stations are counted; outside details and termite findings are not', () => {
    const s = { marks: [
      { id: 's1', kind: 'sentricon' as const, pts: [{ x: 1, y: 1 }] }, { id: 's2', kind: 'sentricon' as const, pts: [{ x: 2, y: 1 }] },
      { id: 't', kind: 'tree' as const, pts: [{ x: 30, y: 30 }] }, { id: 'pl', kind: 'pool' as const, pts: [{ x: 0, y: 40 }, { x: 10, y: 60 }] },
      { id: 'te', kind: 'termite' as const, pts: [{ x: 3, y: 3 }] }] };
    expect(productCounts([s])).toEqual(['2 Sentricon stations']);
    expect(numberedMarks([{ label: 'Main', ...s }]).filter(m => m.n).map(m => m.kind)).toEqual(['termite']);
  });
});

describe('damaged lumber (Tyler 2026-12-14)', () => {
  it('is a numbered line in Findings that is never counted as a product', async () => {
    const { kindInfo, isLineKind, productCounts, proposalPlan } = await import('./crewMarks');
    const k = kindInfo('damaged_lumber');
    expect(k.group).toBe('Findings');
    expect(k.numbered).toBe(true);
    expect(isLineKind('damaged_lumber')).toBe(true);
    const marks = [{ id: 'a', kind: 'damaged_lumber' as const, pts: [{ x: 1, y: 1 }, { x: 9, y: 1 }], size: 'Joist', note: 'rotted 8 ft' }];
    expect(productCounts([{ marks }])).toEqual([]);
    const s = { id: 's', label: 'Main', areaType: 'crawlspace', includeInTotals: true, walls: [{ lengthFt: 10, dirDeg: 0 }, { lengthFt: 10, dirDeg: 90 }, { lengthFt: 10, dirDeg: 180 }], marks } as Section;
    const map = proposalPlan([s], () => false)!;
    const m = map.marks.find(x => x.kind === 'damaged_lumber')!;
    expect(m.n).toBe(1);
    expect(m.shape).toBe('line');
    expect(m.note).toBe('Joist - rotted 8 ft');
  });
});

import { snapPoint as _snap, productCounts as _counts, proposalPlan as _plan } from './crewMarks';
describe('Dec 14 2026 drawing feedback', () => {
  const house = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 30 }, { x: 0, y: 30 }, { x: 0, y: 0 }];
  it('line ends snap to a house corner, then a wall', () => {
    expect(_snap({ x: 39.5, y: 0.4 }, [], 1.5, [house])).toEqual({ x: 40, y: 0 });
    expect(_snap({ x: 20.3, y: 0.5 }, [], 1.5, [house])).toEqual({ x: 20.3, y: 0 });
    expect(_snap({ x: 20, y: 10 }, [], 1.5, [house])).toEqual({ x: 20, y: 10 });
  });
  it('counts vent covers', () => {
    expect(_counts([{ marks: [{ id: 'a', kind: 'vent_cover', pts: [{ x: 1, y: 1 }] }, { id: 'b', kind: 'vent_cover', pts: [{ x: 2, y: 1 }] }] }])).toContain('2 vent covers');
  });
  it('a name turned into text is not drawn twice', () => {
    const s = { id: 's', label: 'garage', areaType: 'porch' as const, includeInTotals: false, nameHidden: true,
      walls: [{ lengthFt: 10, dirDeg: 0 }, { lengthFt: 10, dirDeg: 90 }, { lengthFt: 10, dirDeg: 180 }, { lengthFt: 10, dirDeg: 270 }],
      marks: [{ id: 't', kind: 'text' as const, pts: [{ x: 2, y: 5 }], note: 'Garage', textFt: 2 }] };
    const m = _plan([s], () => true)!;
    expect(m.sections[0].label).toBe('');
    expect(m.marks.find(k => k.shape === 'text')?.note).toBe('Garage');
  });
});

describe('beam / joist lines (Nathan 2026-12-21)', () => {
  it('only beams and joists are kept straight', () => {
    expect(isStraightKind('beam')).toBe(true);
    expect(isStraightKind('joist')).toBe(true);
    expect(isStraightKind('drain')).toBe(false);
    expect(isStraightKind(null)).toBe(false);
  });
  it('straightens to the closer of across or up-and-down', () => {
    expect(straighten({ x: 0, y: 0 }, { x: 10, y: 2 })).toEqual({ x: 10, y: 0 });
    expect(straighten({ x: 0, y: 0 }, { x: -1, y: -8 })).toEqual({ x: 0, y: -8 });
  });
  it('duplicates a line beside the original', () => {
    expect(duplicateMark({ kind: 'joist', pts: [{ x: 0, y: 5 }, { x: 20, y: 5 }] }).pts).toEqual([{ x: 0, y: 7 }, { x: 20, y: 7 }]);
    expect(duplicateMark({ kind: 'beam', pts: [{ x: 4, y: 0 }, { x: 4, y: 30 }] }).pts).toEqual([{ x: 6, y: 0 }, { x: 6, y: 30 }]);
    expect(duplicateMark({ kind: 'pier', pts: [{ x: 1, y: 1 }] }).pts).toEqual([{ x: 3, y: 3 }]);
  });
});

describe('wall lengths never overlap (Nathan 2026-12-21)', () => {
  const measure = (t: string, s: number) => ({ w: t.length * s * 0.55, h: s });
  const overlaps = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
    Math.abs(a.x - b.x) * 2 < a.w + b.w - 1e-6 && Math.abs(a.y - b.y) * 2 < a.h + b.h - 1e-6;
  it('labels a shared wall once', () => {
    const house = [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }, { x: 0, y: 0 }];
    const garage = [{ x: 20, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 20 }, { x: 20, y: 20 }, { x: 20, y: 0 }];
    const [a, b] = placeLabels([{ pts: house, size: 2 }, { pts: garage, size: 2 }], measure);
    expect(a.length).toBe(4);
    expect(b.length).toBe(3); // the 20 ft wall at x = 20 is already labelled
  });
  it('moves labels apart when walls sit on top of each other (the "1420\'" in the video)', () => {
    const pts = [{ x: 0, y: 0 }, { x: 21, y: 0 }, { x: 21, y: 21 }, { x: 0, y: 21 }, { x: 0, y: 0 }, { x: 0, y: 21 }, { x: 14, y: 21 }];
    const [ls] = placeLabels([{ pts, size: 2 }], measure);
    const boxes = ls.map(l => ({ x: l.x, y: l.y, w: l.w, h: l.h }));
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(overlaps(boxes[i], boxes[j])).toBe(false);
  });
  it('keeps a length off a building name', () => {
    const pts = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }, { x: 0, y: 0 }];
    const name = { x: -2, y: -4, w: 10, h: 3 }; // sits right where the top wall's length would go
    const [ls] = placeLabels([{ pts, size: 2 }], measure, 0.3, [name]);
    for (const l of ls) expect(overlaps({ x: l.x, y: l.y, w: l.w, h: l.h }, { x: name.x + name.w / 2, y: name.y + name.h / 2, w: name.w, h: name.h })).toBe(false);
  });
});

describe('PDF wall lengths match the app', () => {
  it('server placeLabels gives the same spots', async () => {
    const srv = await import('../../../supabase/functions/submit-proposal/crewmap');
    const wdi = await import('../../../supabase/functions/submit-wdi/crewmap');
    const measure = (t: string, s: number) => ({ w: t.length * s * 0.55, h: s });
    const pts = [{ x: 0, y: 0 }, { x: 21, y: 0 }, { x: 21, y: 21 }, { x: 0, y: 21 }, { x: 0, y: 0 }, { x: 0, y: 21 }, { x: 14, y: 21 }];
    const app = placeLabels([{ pts, size: 2 }], measure);
    expect(srv.placeLabels([{ pts, size: 2 }], measure)).toEqual(app);
    expect(wdi.placeLabels([{ pts, size: 2 }], measure)).toEqual(app);
  });
});

describe('Repeat rows (Nathan 2026-12-21)', () => {
  it('adds joists 16 in apart going down', () => {
    const j = { kind: 'joist' as const, pts: [{ x: 0, y: 0 }, { x: 20, y: 0 }] };
    const rows = repeatMark(j, 3, 16 / 12, 90);
    expect(rows.map(r => r.pts[0].y)).toEqual([1.33, 2.67, 4]);
    expect(rows.every(r => r.pts[1].x === 20)).toBe(true);
    expect(repeatDir(j)).toBe(90);
    expect(repeatDir({ pts: [{ x: 0, y: 0 }, { x: 0, y: 9 }] })).toBe(0);
  });
  it('adds piers every 8 ft to the right', () => {
    expect(repeatMark({ kind: 'pier' as const, pts: [{ x: 2, y: 3 }] }, 2, 8, 0).map(r => r.pts[0])).toEqual([{ x: 10, y: 3 }, { x: 18, y: 3 }]);
  });
});
