import { describe, expect, it } from 'vitest';
import fallback from '../data/fallback_prices.json';
import type { BookItem, PriceBook } from './priceBook';
import { buildProposalDoc, chosenBlocks, proposalView } from './proposalDoc';
import { defaultPackaging, type PackageKey } from './packages';
import { emptyCustomer } from '../screens/CustomerScreen';
import type { Work } from '../screens/WorkScreen';

const items = fallback.items as BookItem[];
const book: PriceBook = { items, source: 'cache', loadedAt: null };
const id = (name: string) => items.find(i => i.name === name)!.id;
const totals = { perimeterLf: 0, interiorSf: 0, atticSf: 0, exteriorLf: 0 };
const work = (declined: PackageKey[] = [], discountPct = 0): Work => ({
  lines: [
    { key: 'vb', itemId: id('Vapor Barrier (10 mil), taped seams'), qty: 1000 },   // moisture 1,650
    { key: 'dh', itemId: id('Dehumidifier (with electrician)'), qty: 1 },           // moisture 3,985
    { key: 'tm', itemId: id('Termidor HE Termite Treatment'), qty: 40 },            // termite 425 (minimum)
  ],
  discountPct, approver: '', down: { pct: 25 }, packaging: { ...defaultPackaging(), declined },
});
const input = (w: Work) => ({ brand: 'talent_pest' as const, customer: emptyCustomer(), book, totals, work: w, suggestions: [], comments: '', method: '' as const });

describe('customer leaves whole packages out', () => {
  it('drops the package from the price, discount and down payment', () => {
    const all = proposalView({ book, totals, work: work() });
    expect(all.quote.total).toBe(6060);
    const v = proposalView({ book, totals, work: work(['termite'], 5) });
    expect(v.packages.map(p => p.key)).toEqual(['moisture']);
    expect(v.declined.map(p => p.key)).toEqual(['termite']);
    expect(v.quote.subtotal).toBe(5635);
    expect(v.quote.total).toBe(5353.25);
    expect(v.down.pct).toBe(25);
    expect(v.lines.map(l => l.key)).toEqual(['vb', 'dh']);
  });
  it('leaving a package out does not take the 3D view away (it goes by the whole proposal, after discount)', () => {
    const v = proposalView({ book, totals, work: work(['moisture'], 5) });
    expect(v.quote.total).toBeLessThan(4000);
    expect(v.fullTotal).toBe(5757);
  });

  it('down payment drops off when what is kept is $4,000 or less, unless the rep asked for one', () => {
    const w = { ...work(['moisture']), down: {} };
    const v = proposalView({ book, totals, work: w });
    expect(v.quote.total).toBe(425);
    expect(v.down.amount).toBe(0);
    expect(v.problems).toEqual([]);
  });

  it('must keep one package', () => {
    expect(proposalView({ book, totals, work: work(['moisture', 'termite']) }).problems).toContain('Keep at least one package.');
  });

  it('email page shows the same totals the rep would', () => {
    const doc = buildProposalDoc(input(work([], 5)));
    expect(doc.choice?.packages.map(p => p.key)).toEqual(['moisture', 'termite']);
    const onPage = chosenBlocks(doc, ['termite']);
    const inPerson = buildProposalDoc(input(work(['termite'], 5))).blocks;
    const rows = (bs: typeof onPage) => bs.filter(b => b.tag).map(b => [b.text, b.kind === 'row' ? b.right : '']);
    expect(rows(onPage)).toEqual(rows(inPerson));
    expect(onPage.some(b => b.pkg === 'termite' && b.kind === 'li')).toBe(false);
    expect(onPage.some(b => b.pkg === 'termite' && b.kind === 'sub')).toBe(true);
    expect(chosenBlocks(doc, [])).toBe(doc.blocks);
  });

  it('no choice when there is only one package', () => {
    const w = { ...work(), lines: work().lines.slice(0, 2) };
    expect(buildProposalDoc(input(w)).choice).toBeUndefined();
  });
});

describe('ongoing service thrown in', () => {
  it('rep price override flows to the total and the ongoing charge', () => {
    const plus = items.find(i => i.name === 'Talent Plus')!;
    const base = work();
    const w: Work = { ...base, lines: [...base.lines, { key: 'tp', itemId: plus.id, qty: 1, initialPrice: 0, recurringPrice: 25 }] };
    const v = proposalView({ book, totals, work: w });
    expect(v.quote.total).toBe(6060);
    expect(Object.values(v.ongoing)).toEqual([25]);
  });
});
