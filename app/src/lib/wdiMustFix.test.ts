import { describe, expect, it } from 'vitest';
import { emptyWdi, mustCheck, type PricedLine, type Wdi } from './wdi';
import { listingParagraphs } from '../../../supabase/functions/submit-wdi/emails';
import type { BookItem } from './priceBook';

// Nathan 2026-12-15: must-fix items match "Our price to correct", termites on the NPMA-33 need a treatment or a reason,
// borderline is never priced, and the email says only what the report prices.
const line = (key: string, name: string, section = 'pest', price = 500): PricedLine =>
  ({ key, item: { name, section } as unknown as BookItem, qty: 1, scope: name, price, recurring: '' });
const prelisting = (): Wdi => {
  const w = emptyWdi();
  Object.assign(w, { on: true, kind: 'prelisting' });
  w.npma.visible = true;
  w.npma.evidence = { on: true, text: 'Termite shelter tubes' };
  w.npma.recommend = { on: true, text: 'Subterranean termites' };
  Object.assign(w.moisture, { fungi: true, excessive: false, damaged: false, obstructed: false });
  return w;
};
const answers = { crawl_standing_water: { value: 'Yes', note: 'Back right corner' }, crawl_damaged_wood: { value: 'Yes', note: '2 joists' } };
const fungus = line('f', 'Fungus/Beetle Treatment'), joist = line('j', 'Floor Joist', 'foundation');

describe('must fix matches the prices', () => {
  it('flags the screenshot case: termites with no termite treatment, standing water with no price', () => {
    const c = mustCheck(prelisting(), answers, [fungus, joist]);
    expect(c.problems[0]).toMatch(/NPMA-33 lists termites/);
    expect(c.problems.some(p => p.includes('Standing water'))).toBe(true);
    expect(c.problems.some(p => p.includes('Fungi') || p.includes('fungi'))).toBe(false);   // fungus treatment matches
    expect(c.problems.some(p => p.includes('Damaged wood'))).toBe(false);                   // joist matches
    expect(c.problems).toHaveLength(2);
  });

  it('a termite treatment clears the termite rule; a reason clears standing water and prints', () => {
    const w = prelisting();
    w.listing.why = { standing_water: 'Seller is having the gutters fixed' };
    const c = mustCheck(w, answers, [fungus, joist, line('t', 'Termidor HE Termite Treatment')]);
    expect(c.problems).toEqual([]);
    expect(c.rows.find(r => r.f.id === 'standing_water')!.why).toBe('Seller is having the gutters fixed');
  });

  it('a termite reason (proof of treatment) covers every termite item', () => {
    const w = prelisting(); w.listing.termiteWhy = 'Sentricon active, service record attached';
    w.listing.cover = { standing_water: '' }; w.listing.why = { standing_water: 'Sump already ordered' };
    expect(mustCheck(w, answers, [fungus, joist]).problems).toEqual([]);
  });

  it('a must-fix price with no item is flagged; picking it for an item clears it', () => {
    const w = prelisting(); w.listing.termiteWhy = 'x';
    const sump = line('s', 'Sump Pump (no electrician)', 'moisture');
    w.listing.moves = { s: 'must' }; w.listing.why = {};
    w.listing.cover = { fungi: 's' };   // wrong pick: fungi now "fixed by" the sump, fungus treatment is orphaned
    let c = mustCheck(w, answers, [fungus, joist, sump]);
    expect(c.problems.some(p => p.startsWith('"Fungus/Beetle Treatment" is priced under Must fix'))).toBe(true);
    w.listing.cover = { standing_water: 's' };
    c = mustCheck(w, answers, [fungus, joist, sump]);
    expect(c.problems).toEqual([]);
  });

  it('only items not on the official forms can be left off', () => {
    const w = prelisting(); w.listing.drop = { evidence: true, standing_water: true };
    const c = mustCheck(w, answers, []);
    expect(c.rows.find(r => r.f.id === 'evidence')!.dropped).toBe(false);
    expect(c.rows.find(r => r.f.id === 'standing_water')!.dropped).toBe(true);
  });
});

describe('pre-listing email', () => {
  it('never claims borderline prices and calls out the borderline warning', () => {
    const html = listingParagraphs({ must_items: 3, must_priced: true, must_notes: true, borderline: true, home_priced: false });
    expect(html).toContain('our price to correct the must-fix items, with a note on any must-fix item we did not price');
    expect(html).toContain('We did not price the borderline items');
    expect(html).toContain('IMPORTANT: Borderline conditions can change a great deal between inspections');
    expect(html).not.toContain('home inspector may flag.');
  });
  it('no borderline, no warning', () => {
    expect(listingParagraphs({ must_items: 0, must_priced: false, must_notes: false, borderline: false, home_priced: false })).not.toContain('IMPORTANT');
  });
});
