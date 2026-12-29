import { describe, expect, it } from 'vitest';
import { buildScene, framing, itemsFor, leftOver, lumber, nearestSpot, offer3d, partShows, photosFor, proposalScene, worth3d, type Scene } from './crawl3d';
import { DOOR_ONLY, FOUR_SECTIONS, HOUSE_AND_ADDITION, NEW_FRAMING, WET_CRAWL } from './crawl3d.fixtures';
import { totals, type Section } from './footprint';
import { sectionIsExtra as isExtra } from '../screens/DrawingScreen';

type F = { sections: Section[]; lines: Parameters<typeof buildScene>[0]['lines'] };
const scene = (f: F, more = {}): Scene => buildScene({ ...f, isExtra, ...more })!;
const keys = (s: Scene, when: 'today' | 'plan', off?: string[]) => itemsFor(s, when, off).map(i => i.key);

describe('3D crawl space: true to the drawing', () => {
  it('uses the drawing’s own square feet and wall lengths', () => {
    for (const f of [HOUSE_AND_ADDITION, WET_CRAWL, FOUR_SECTIONS, NEW_FRAMING]) expect(scene(f).measured.sf).toBe(Math.round(totals(f.sections).interiorSf));
    const s = scene(HOUSE_AND_ADDITION);
    expect(s.measured.sf).toBe(1652);
    expect(s.dims.map(d => d.text).sort()).toEqual(["12'", "12'", "14'", "16'", "22'", "26'", "36'", "42'", "42'"].sort());
    expect(scene(FOUR_SECTIONS).measured.sf).toBe(2404);
  });
  it('puts every mark exactly where and how long it was drawn', () => {
    const s = scene(HOUSE_AND_ADDITION), plan = s.parts.filter(p => p.when === 'plan');
    expect(plan.filter(p => p.k === 'beam').map(p => p.pts)).toContainEqual([[24.8, 16.3], [31.1, 16.3]]);
    expect(plan.filter(p => p.k === 'post').map(p => p.pts[0])).toEqual(expect.arrayContaining([[13.7, 1.8], [37.9, 16.1], [31, 16.3], [24.8, 16.3], [23.5, 14.8], [20.8, 14.9]]));
    expect(plan.filter(p => p.k === 'joist').map(p => p.pts)).toContainEqual([[12.2, 0], [12.2, 7.8]]);
    expect(plan.find(p => p.k === 'dehu')!.pts).toEqual([[20, 3.5]]);
    const patch = plan.find(p => p.k === 'subfloor')!;
    expect(patch.w! * patch.d!).toBeCloseTo(50, 0); // the 50 sq ft that was sold
  });
  it('draws lumber at its real size', () => {
    expect(lumber('2x8x12', { w: 1, d: 1 })).toEqual({ w: 1.5 / 12, d: 7.25 / 12, ft: 12 });
    expect(lumber('6x6x8', { w: 1, d: 1 }).w).toBeCloseTo(5.5 / 12);
  });
  it('tells a new beam from a replaced one, and follows the rep’s pick', () => {
    const s = scene(HOUSE_AND_ADDITION), beams = s.parts.filter(p => p.k === 'beam');
    expect(beams.filter(p => p.when === 'plan' && p.style === 'add')).toHaveLength(3);
    expect(beams.filter(p => p.when === 'today').map(p => p.pts)).toEqual([[[35.6, 10.9], [31.7, 10.9]]]); // only the replaced one is there today
  });
  it('keeps the addition wall as an inside wall', () => {
    const w = scene(HOUSE_AND_ADDITION).walls;
    expect(w.some(q => q.kind === 'mid')).toBe(true);
    const out = w.filter(q => q.kind === 'out').reduce((t, q) => t + Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]), 0);
    expect(out).toBeCloseTo(12 + 42 + 12 + 22 + 26 + 14 + 16 + 36, 0);
  });
  it('spaces the other joists 16 inches and never doubles a marked one', () => {
    const s = scene(NEW_FRAMING), f = framing(s);
    expect(f.joists.length).toBeGreaterThan(5);
    for (const j of f.joists) for (const p of s.parts.filter(q => q.k === 'joist')) {
      const near = Math.abs(j.at - p.pts[0][1]) < 0.3, a = Math.min(p.pts[0][0], p.pts[1][0]), b = Math.max(p.pts[0][0], p.pts[1][0]);
      if (near) expect(Math.min(j.to, b) - Math.max(j.from, a)).toBeLessThan(0.6);
    }
  });
});

describe('3D crawl space: only the work on this proposal', () => {
  it('shows nothing that was not sold', () => {
    const s = scene(NEW_FRAMING);
    expect(keys(s, 'plan')).not.toContain('insulation-in');
    expect(s.parts.some(p => p.k === 'foam' || (p.k === 'insulation' && p.when === 'plan'))).toBe(false);
    expect(s.plan.find(i => i.key === 'vapor')!.t).toBe('New vapor barrier');
    expect(s.plan.find(i => i.key === 'insulation')!.t).toBe('Old insulation removed');
    expect(s.plan.find(i => i.key === 'vapor')!.d.map(d => d.text).join(' ')).toContain('1,108 of the 1,388 sq ft');
    expect(s.also.map(a => a.text)).toEqual(['Misc Hourly Work (4)']);
  });
  it('hourly and custom lines count for a job only when the rep’s words name it', () => {
    const f = { sections: HOUSE_AND_ADDITION.sections, lines: [{ name: 'Misc Hourly Work', scope: 'Replace two joists.', note: 'Replace two joists', qty: 4, pkg: 'structural' }] };
    const s = scene(f);
    expect(keys(s, 'plan')).toEqual(['joist']);
  });
  it('leaves a package out of the plan, and keeps what it would have fixed', () => {
    const s = scene(HOUSE_AND_ADDITION);
    expect(keys(s, 'plan', ['moisture'])).not.toContain('vapor');
    expect(leftOver(s).map(i => i.key)).toEqual([]);
    expect(leftOver(s, ['moisture']).map(i => i.key)).toEqual(expect.arrayContaining(['rot', 'vapor', 'insulation']));
    const old = s.parts.find(p => p.k === 'beam' && p.when === 'today')!;
    expect(partShows(old, 'plan')).toBe(false);
    expect(partShows(old, 'plan', ['structural'])).toBe(true);
  });
  it('says so when something marked has no repair', () => {
    expect(leftOver(scene(WET_CRAWL)).map(i => i.key)).toEqual(expect.arrayContaining(['joist', 'beam', 'water', 'exclusion']));
  });
  it('never says mold', () => {
    for (const f of [HOUSE_AND_ADDITION, WET_CRAWL, FOUR_SECTIONS, NEW_FRAMING]) expect(JSON.stringify(scene(f))).not.toMatch(/mold/i);
  });
});

describe('3D crawl space: when it is offered', () => {
  it('needs a real crawl space and at least three things marked', () => {
    expect(worth3d(DOOR_ONLY.sections)).toBe(false);
    expect(worth3d(HOUSE_AND_ADDITION.sections)).toBe(true);
    expect(worth3d([])).toBe(false);
  });
  it('is offered only at $4,000 or more, and still needs the marks', () => {
    expect(offer3d(HOUSE_AND_ADDITION.sections, 3999.99)).toBe(false);
    expect(offer3d(HOUSE_AND_ADDITION.sections, 4000)).toBe(true);
    expect(offer3d(DOOR_ONLY.sections, 20000)).toBe(false);
    const scene = (total: number) => proposalScene({ sections: HOUSE_AND_ADDITION.sections, isExtra: () => false, packages: [], total, view: { on: true } });
    expect(scene(3999.99)).toBeNull(); // ticked earlier, then the price dropped: nothing goes on the customer's link
    expect(scene(4000)).not.toBeNull();
  });
  it('matches photos to the spot the rep picked', () => {
    const s = scene(HOUSE_AND_ADDITION), rot = s.today.find(i => i.key === 'rot')!;
    expect(photosFor(rot, [{ spot: rot.marks[1] }, { spot: 'nope' }, {}])).toHaveLength(1);
  });
  it('ties a tap to the closest mark', () => {
    const ms = HOUSE_AND_ADDITION.sections[0].marks!;
    expect(ms.find(m => m.id === nearestSpot(ms, { x: 19.5, y: 4 }, 5))!.kind).toBe('dehu');
    expect(nearestSpot(ms, { x: 200, y: 4 }, 5)).toBeNull();
  });
  it('takes the height the rep measured, within reason', () => {
    expect(scene(HOUSE_AND_ADDITION, { view: { heightIn: 30 } }).h).toBe(2.5);
    expect(scene(HOUSE_AND_ADDITION, { view: { heightIn: 900 } }).h).toBe(8);
  });
});
