import { describe, expect, it } from 'vitest';
import fallback from '../data/fallback_prices.json';
import type { BookItem } from './priceBook';
import { autoPitch, buildPackages, defaultPackaging, packageFor, scopeText } from './packages';

const items = fallback.items as BookItem[];
const get = (name: string) => items.find(i => i.name === name)!;
const line = (name: string, qty: number, key = name) => ({ key, item: get(name), qty });

describe('packages', () => {
  it('every price book item has a home', () => {
    for (const i of items) expect(packageFor(i)).toBeTruthy();
    expect(packageFor(get('French Drain (inside)'))).toBe('water');
    expect(packageFor(get('Drip Edge (one story)'))).toBe('exterior');
    expect(packageFor(get('Vapor Barrier (10 mil), staked'))).toBe('moisture');
    expect(packageFor(get('Talent Plus'))).toBe('ongoing');
  });

  it('bundles lines and prices each package once', () => {
    const pk = buildPackages([
      line('Vapor Barrier (10 mil), taped seams', 1000), line('Dehumidifier (with electrician)', 1),
      line('French Drain (inside)', 100), line('Floor Joist 2x8x12', 2), line('Termidor HE Termite Treatment', 40),
    ], defaultPackaging());
    expect(pk.map(p => p.key)).toEqual(['structural', 'moisture', 'termite']);
    const m = pk[1];
    expect(m.name).toBe('Crawl Space Waterproofing & Moisture Control Package');
    expect(m.price).toBe(1650 + 3985 + 3500);
    expect(m.warranties).toContain('Aprilaire 5-year dehumidifier warranty');
    expect(pk[2].price).toBe(425); // minimum applies inside the package
  });

  it('rep can split water out, rename, and move lines', () => {
    const p = { ...defaultPackaging(), combineWater: false, names: { structural: 'Floor Repair' }, moves: { j: 'moisture' as const } };
    const pk = buildPackages([line('French Drain (inside)', 50), line('Floor Joist 2x8x12', 1, 'j')], p);
    expect(pk.map(x => x.key)).toEqual(['water', 'moisture']);
    expect(pk.find(x => x.key === 'moisture')!.lines[0].item.name).toBe('Floor Joist 2x8x12');
  });

  it('scope text has quantities, never prices', () => {
    expect(scopeText(line('Vapor Barrier (10 mil), staked', 1452))).toMatch(/^Install a 10 mil .*staked .*\(1,452 sq ft\)\.$/);
    expect(scopeText(line('Floor Joist 2x8x12', 3))).toMatch(/floor joists .*\(qty 3\)\.$/);
    expect(scopeText(line('Talent Plus', 1))).toMatch(/^General pest and rodent control/);
    expect(scopeText({ key: 'x', qty: 2, item: { ...get('Floor Joist 2x8x12'), description: null } })).toBe('Floor Joist 2x8x12 (qty 2)');
    expect(scopeText(line('Termidor HE Termite Treatment', 140))).not.toMatch(/\$/);
    // Custom item prints the rep's own words (Nathan 2026-12-22).
    expect(scopeText({ key: 'c', qty: 1, note: 'Screen in under the back deck', item: { ...get('Floor Joist 2x8x12'), name: 'Custom item', unit: 'lump', description: 'Custom work as described.' } })).toBe('Screen in under the back deck.');
  });
});

describe('beam replace or reinforce', () => {
  it('scope text follows the rep choice', () => {
    expect(scopeText(line('Beam', 1))).toMatch(/^Replace the damaged beam/);
    expect(scopeText({ ...line('Beam', 1), variant: 'reinforce' })).toMatch(/^Reinforce the damaged beam/);
    expect(items.some(i => i.name === 'Girder')).toBe(false);
  });
});

describe('bundle packages (Nathan 2026-12-18)', () => {
  it('puts bundle lines in one package, first, under the bundle name', () => {
    const [a, b, c] = items.filter(i => i.section !== 'recurring').slice(0, 3);
    const lines = [a, b, c].map((item, n) => ({ key: `k${n}`, item, qty: 1 }));
    const p = { ...defaultPackaging(), moves: { k0: 'b:x' as const, k1: 'b:x' as const }, bundles: { 'b:x': { name: 'Basic Crawl Space Package', pitch: 'Dry and clean.' } } };
    const out = buildPackages(lines, p);
    expect(out[0].key).toBe('b:x');
    expect(out[0].name).toBe('Basic Crawl Space Package');
    expect(out[0].lines.map(l => l.key)).toEqual(['k0', 'k1']);
    // a bundle that is no longer on the proposal falls back to the usual packages
    expect(buildPackages(lines, { ...p, bundles: {} }).some(x => x.key === 'b:x')).toBe(false);
  });

  it('fits the package line to what is in it (Ricky 2026-12-28)', () => {
    const it_ = (name: string) => ({ item: { name } as BookItem });
    expect(autoPitch('exterior', [it_('Exclusion (seal entry point)')])).toBe('Seals the outside of your home against pest entry.');
    expect(autoPitch('exterior', [it_('Siding Shield')])).toMatch(/water and pest/);
    expect(autoPitch('termite', [it_('Termidor HE Termite Treatment')])).toBe('Treats your home for subterranean termites.');
    expect(autoPitch('termite', [it_('Termidor HE Termite Treatment'), it_('Fungus/Beetle Treatment')])).toMatch(/wood-destroying/);
  });

  it("uses the rep's own package description when written", () => {
    const item = { id: 'x', name: 'Exclusion (seal entry point)', section: 'pest', unit: 'each', unit_price: 200 } as unknown as BookItem;
    const pk = { ...defaultPackaging(), pitches: { exterior: 'Our words.' } };
    expect(buildPackages([{ key: 'a', item, qty: 1 }], pk)[0].pitch).toBe('Our words.');
  });
});
