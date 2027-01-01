import { describe, expect, it } from 'vitest';
import fallback from '../data/fallback_prices.json';
import { APPROVERS as SERVER_APPROVERS, approvalFor, checkProposal } from '../../../supabase/functions/submit-proposal/checks';
import { chosenBlocks as serverChosen, financedBlocks as serverFinanced, type Block, type Choice } from '../../../supabase/functions/submit-proposal/choice';
import type { BookItem, PriceBook } from './priceBook';
import { APPROVERS } from './pricing';
import { chosenBlocks, financedBlocks } from './proposalDoc';
import { buildSubmission, type SubmitInput } from './submit';
import { defaultPackaging } from './packages';
import { emptyCustomer } from '../screens/CustomerScreen';
import { workIsSellable, type Work } from '../screens/WorkScreen';

const items = fallback.items as BookItem[];
const book: PriceBook = { items, source: 'cache', loadedAt: null };
const id = (name: string) => items.find(i => i.name === name)!.id;
const totals = { perimeterLf: 0, interiorSf: 0, atticSf: 0, exteriorLf: 0 };
const work = (p: Partial<Work> = {}): Work => ({
  lines: [
    { key: 'vb', itemId: id('Vapor Barrier (10 mil), taped seams'), qty: 1000 },
    { key: 'dh', itemId: id('Dehumidifier (with electrician)'), qty: 1 },
    { key: 'tm', itemId: id('Termidor HE Termite Treatment'), qty: 40 }, // 425 minimum
    { key: 'tp', itemId: id('Talent Plus'), qty: null },
  ],
  discountPct: 0, approver: '', down: { pct: 25 }, packaging: defaultPackaging(), ...p,
});
/** What the app sends, through JSON like the real request. */
const sent = (w: Work, method: SubmitInput['method'] = '') => JSON.parse(JSON.stringify(buildSubmission({
  brand: 'talent_pest', customer: emptyCustomer(), book, totals, work: w, suggestions: [], comments: '', method,
  clientRef: 'x', sections: [], answers: {}, customerSig: null, repSig: null, signedAt: null }))) as ReturnType<typeof buildSubmission>;
const check = (s: ReturnType<typeof sent>) => checkProposal({ quote: s.quote, lines: s.lines, military: s.app_draft.work.military === true, doc: s.doc as never });

describe('server checks before a proposal is saved', () => {
  it('accepts everything the app sends', () => {
    for (const w of [work(), work({ discountPct: 3.33 }), work({ discountPct: 7.5 }), work({ discountPct: 10, military: true }), work({ discountPct: 10, approver: 'Ian Shiner' }),
      work({ discountPct: 17, military: true, approver: 'John Tessier' }), work({ closing: true }), work({ discountPct: 5, packaging: { ...defaultPackaging(), declined: ['termite'] } })])
      expect(check(sent(w))).toBeNull();
  });
  it('10% and up needs John, Ian or Nathan, except military 10% on its own', () => {
    expect(check(sent(work({ discountPct: 10 })))).toBe('Choose who approved the 10% discount.');
    expect(check(sent(work({ discountPct: 10, approver: 'Tyler Jackson' })))).toContain('Choose who approved');
    expect(check(sent(work({ discountPct: 10.5, military: true })))).toContain('Choose who approved');
    expect(check(sent(work({ discountPct: 9.99 })))).toBeNull();
    expect([approvalFor(5, false), approvalFor(6, false), approvalFor(10, true), approvalFor(10, false)]).toEqual(['none', 'manager_flag', 'none', 'approved']);
    expect(SERVER_APPROVERS).toEqual(APPROVERS);
  });
  it('refuses a discount hidden in the totals, the lines or what the customer signs', () => {
    const bad = (f: (s: ReturnType<typeof sent>) => void) => { const s = sent(work({ discountPct: 5 })); f(s); return check(s); };
    expect(bad(s => { s.quote.total -= 1000; })).toContain('do not add up');
    expect(bad(s => { s.quote.discount_amount += 1000; s.quote.total -= 1000; })).toContain('do not add up');
    expect(bad(s => { s.lines[0].line_total = 1; })).toContain('do not add up');
    expect(bad(s => { s.doc.choice!.discountPct = 40; })).toContain('do not add up');
    expect(bad(s => { const t = s.doc.blocks.find(b => b.tag === 'total' && b.kind === 'row' && b.bold)!; (t as { right: string }).right = '$10.00'; })).toContain('do not add up');
    expect(bad(s => { (s.quote as { total: unknown }).total = null; })).toContain('do not add up');
  });
  it('refuses a quantity of 0, on the screen and on the server', () => {
    const w = work(); w.lines[0].qty = null; // follows the drawing, and there is none
    expect(workIsSellable(w, book, totals).problems[0]).toMatch(/^Vapor Barrier \(10 mil\), taped seams has a quantity of 0/);
    expect(check(sent(w))).toMatch(/quantity of 0/);
    const t = work(); t.lines[2].qty = 0; // a minimum price still needs a quantity
    expect(check(sent(t))).toMatch(/^Termidor.*quantity of 0/);
    expect(workIsSellable(work(), book, totals).problems).toEqual([]);
  });
});

describe('financing picked on the emailed page', () => {
  const rows = (bs: { tag?: string; text: string; right?: string }[]) => bs.filter(b => b.tag === 'total').map(b => [b.text, b.right]);
  it('shows no down payment and the full balance, the same on the page, in the signed copy and in person', () => {
    const doc = sent(work()).doc;
    expect(rows(doc.blocks as never)).toContainEqual(['Down payment (25%)', '$1,565.00']);
    const page = rows(financedBlocks(doc.blocks) as never);
    expect(page).toContainEqual(['Down payment', '$0.00']);
    expect(page).toContainEqual(['Balance at completion', '$6,260.00']);
    expect(rows(serverFinanced(doc.blocks as Block[]))).toEqual(page);
    expect(rows(sent(work({ down: {} }), 'finance_5yr').doc.blocks as never)).toEqual(page);
    expect(rows(financedBlocks(chosenBlocks(doc, ['termite'])) as never)).toEqual(rows(serverFinanced(serverChosen(doc.blocks as Block[], doc.choice as Choice, ['termite']))));
  });
  it('leaves jobs paid at closing alone', () => {
    const b = sent(work({ closing: true, down: {} })).doc.blocks;
    expect(rows(financedBlocks(b) as never)).toEqual(rows(b as never));
  });
});
