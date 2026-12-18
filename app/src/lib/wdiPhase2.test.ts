import { describe, expect, it } from 'vitest';
import { emptyWdi, lineLabel, listingFindings, mustCheck, orderedBy, repairBlocksSentence, blocksRelocation, wdiFee, wdiProblems, wdiSteps, type PricedLine, type Wdi } from './wdi';
import type { BookItem, PriceBook } from './priceBook';
import { bookFor } from './priceBook';
import { defaultQty, quote } from './pricing';
import { woodCounts } from './crewMarks';
import { choiceTotals, totalBlocks, keptDownPct } from './proposalDoc';
import { notices } from './terms';
import { tmrBody, listingParagraphs } from '../../../supabase/functions/submit-wdi/emails';
import { choiceTotals as serverTotals } from '../../../supabase/functions/submit-proposal/choice';

// Nathan's WDI walkthrough feedback, 2026-12-15.
const line = (key: string, name: string, section = 'moisture', qty = 1, unit = 'each'): PricedLine =>
  ({ key, item: { name, section, unit } as unknown as BookItem, qty, scope: name, price: 100, recurring: '' });
const pre = (): Wdi => {
  const w = emptyWdi(); Object.assign(w, { on: true, kind: 'prelisting' });
  w.npma.visible = false; w.npma.noAction = { on: true, text: '' };
  Object.assign(w.moisture, { fungi: false, excessive: false, damaged: false, obstructed: false });
  return w;
};

describe('pre-listing basics', () => {
  it('fee is $55 pre-listing and $110 buyer side; a different fee needs a reason', () => {
    expect(wdiFee('prelisting')).toBe(55); expect(wdiFee('buyer')).toBe(110);
    const w = pre(); w.fee = '55'; w.license = '1'; w.sig = 'x';
    expect(wdiProblems(w, { last_name: 'A', address: '1 Main' }).some(p => p.includes('fee'))).toBe(false);
    w.fee = '110';
    expect(wdiProblems(w, { last_name: 'A', address: '1 Main' }).some(p => p.includes('not $55'))).toBe(true);
  });
  it('pre-listing is always ordered by the seller', () => {
    const w = pre(); w.orderedBy = '';
    expect(orderedBy(w)).toBe('seller');
    expect(wdiProblems(w, { last_name: 'A', address: '1 Main' }).some(p => p.includes('who ordered'))).toBe(false);
  });
  it('both kinds have the drawing step', () => {
    expect(wdiSteps('buyer')).toContain('Drawing');
    expect(wdiSteps('prelisting')).toContain('Drawing');
  });
});

describe('vapor barrier on the Work step', () => {
  const a = { crawl_vapor_barrier: { value: 'Needs Attention', note: '' } };
  it('goes under Must fix with its finding, and is not also borderline', () => {
    const w = pre();
    const vb = line('v', 'Vapor Barrier (10 mil), staked', 'moisture', 1200, 'sf');
    const c = mustCheck(w, a, [vb]);
    expect(c.problems).toEqual([]);
    expect(c.rows.map(r => r.f.text)).toContain('Vapor barrier needs attention');
    expect(listingFindings(w, a, ['Vapor Barrier (10 mil), staked']).borderline).toEqual([]);
    expect(listingFindings(w, a, []).borderline).toEqual(['Vapor barrier needs attention']);
  });
});

describe('obstructions to repairs', () => {
  it('prints one sentence and flags relocation for plumbing, wiring or HVAC', () => {
    const m = { repairBlocks: ['Low clearance', 'Plumbing through or next to joists', 'Other'], repairBlocksText: 'Back bedroom' };
    expect(repairBlocksSentence(m)).toBe('Obstructions to repairs (must be remedied before repairs can be made): low clearance; plumbing through or next to joists; Back bedroom.');
    expect(blocksRelocation(m)).toBe(true);
    expect(blocksRelocation({ repairBlocks: ['Low clearance'] })).toBe(false);
    expect(repairBlocksSentence({})).toBe('');
  });
  it('goes in both emails', () => {
    const s = 'Obstructions to repairs (must be remedied before repairs can be made): low clearance.';
    expect(tmrBody('proposal' as never, { condo: false, sentricon: false, blocksRepairs: false, repairBlocks: s })).toContain('low clearance');
    expect(listingParagraphs({ must_items: 0, must_priced: false, must_notes: false, borderline: false, home_priced: false }, s)).toContain('low clearance');
  });
});

describe('real estate prices', () => {
  const items = [
    { id: 'a', name: 'Vapor Barrier (10 mil), staked', unit_price: 1.55, re_unit_price: 1.10 },
    { id: 'b', name: 'Sentricon Real Estate (install + 1 year)', unit_price: 1400, re_only: true },
    { id: 'c', name: 'Beam', unit_price: 625, re_unit_price: null },
  ] as unknown as BookItem[];
  const book: PriceBook = { items, source: 'live', loadedAt: null };
  it('uses RE prices and offers Sentricon RE only on real estate work', () => {
    expect(bookFor(book, true).items.map(i => i.unit_price)).toEqual([1.10, 1400, 625]);
    expect(bookFor(book, false).items.map(i => i.name)).toEqual(['Vapor Barrier (10 mil), staked', 'Beam']);
    expect(bookFor(book, false).items[0].unit_price).toBe(1.55);
  });
});

describe('woodwork counts from the drawing', () => {
  it('2 joist marks of 2x8x8 make qty 2, and the report says (2)', () => {
    const sections = [{ label: 'Crawl', marks: [
      { id: '1', kind: 'joist', pts: [{ x: 0, y: 0 }, { x: 4, y: 0 }], count: 2, size: '2x8x8' },
      { id: '2', kind: 'damaged_lumber', pts: [{ x: 0, y: 0 }, { x: 4, y: 0 }], size: 'Sill plate' },
    ] }] as never;
    const counts = woodCounts(sections);
    expect(counts['Floor Joist 2x8x8']).toBe(2);
    expect(counts['Sill Plate (under 8 ft)']).toBe(1);
    const joist = { name: 'Floor Joist 2x8x8', qty_source: 'manual', unit: 'each' } as unknown as BookItem;
    expect(defaultQty(joist, { perimeterLf: 0, interiorSf: 0, atticSf: 0, exteriorLf: 0, counts })).toBe(2);
    expect(lineLabel(line('j', 'Floor Joist 2x8x8', 'foundation', 2))).toBe('Floor Joist 2x8x8 (2)');
    expect(lineLabel(line('s', 'Sill Plate (under 8 ft)', 'foundation', 1))).toBe('Sill Plate (under 8 ft) (1)');
    expect(lineLabel(line('f', 'Fungus/Beetle Treatment', 'moisture', 900, 'sf'))).toBe('Fungus/Beetle Treatment');
  });
});

describe('down payment', () => {
  const lines = [{ item: { name: 'x', section: 'foundation', unit_price: 5000, min_price: null } as unknown as BookItem, qty: 1 }];
  it('no down payment is required when financed or paid at closing', () => {
    expect(quote(lines, 0).requiredDownPct).toBe(25);
    expect(quote(lines, 0, { noDown: true }).requiredDownPct).toBe(0);
    expect(keptDownPct(0, 5000, true)).toBe(0);
    expect(keptDownPct(0, 5000)).toBe(25);
  });
  it('closing proposals say "Due at closing", app and server alike, with the 45-day interest notice', () => {
    const c = { packages: [{ key: 'a', name: 'A', price: 5000, recurring: {} }, { key: 'b', name: 'B', price: 500, recurring: {} }], discountPct: 0, downPct: 0, military: false, noDown: true, closing: true };
    const t = choiceTotals(c, ['b']);
    expect(t.down.amount).toBe(0);
    expect(totalBlocks(t, false).map(b => b.text)).toContain('Due at closing');
    expect(serverTotals(c, ['b']).down.amount).toBe(0);
    expect(notices(true).join(' ')).toMatch(/due at closing.*1\.5% per month.*45 days/is);
    expect(notices(false).join(' ')).toMatch(/45 days after completion/);
    expect(notices(false).join(' ')).toMatch(/\$250 cancellation fee/);
  });
});
