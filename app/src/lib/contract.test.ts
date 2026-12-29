import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fallback from '../data/fallback_prices.json';
import { chosenBlocks as serverChosen, type Block, type Choice } from '../../../supabase/functions/submit-proposal/choice';
import { emptyCustomer } from '../screens/CustomerScreen';
import type { Work } from '../screens/WorkScreen';
import { STATEMENT, cancelBy, noticeOfCancellation, stampSchedule, workDates } from './contract';
import type { BookItem, PriceBook } from './priceBook';
import { buildProposalDoc, chosenBlocks } from './proposalDoc';

const items = fallback.items as BookItem[], book: PriceBook = { items, source: 'cache', loadedAt: null };
const id = (n: string) => items.find(i => i.name === n)!.id;
const work = (p: Partial<Work> = {}): Work => ({ lines: [{ key: 'tm', itemId: id('Termidor HE Termite Treatment'), qty: 40 }, { key: 'dh', itemId: id('Dehumidifier (with electrician)'), qty: 1 }], discountPct: 0, approver: '', down: {}, ...p });
const doc = (p: Partial<Work> = {}, signed = false, now = new Date('2026-12-29T15:00:00Z')) =>
  buildProposalDoc({ brand: 'talent_pest', customer: emptyCustomer(), book, totals: { perimeterLf: 0, interiorSf: 0, atticSf: 0, exteriorLf: 0 }, work: work(p), suggestions: [], comments: '', method: '', signed }, now);

describe('Virginia contract terms', () => {
  it('the server copy is the same file, and the state sheet is the exact one the server expects', () => {
    expect(readFileSync('../supabase/functions/submit-proposal/contract.ts', 'utf8')).toBe(readFileSync('src/lib/contract.ts', 'utf8'));
    expect(createHash('sha256').update(readFileSync(`public/${STATEMENT.file}`)).digest('hex')).toBe(STATEMENT.sha256);
  });
  it('has every item in 18VAC50-22-260 B 9', () => {
    const t = doc({}, true).blocks.map(b => `${b.text} ${b.kind === 'row' ? b.right : ''}`).join('\n');
    for (const re of [/begin on or about .*estimated completion date is/, /Total Investment/, /Down payment/, /Balance at completion/, /Recommended Solutions/,
      /do not constitute abandonment/, /not included in calculating timeframes/, /building permits, inspections, and zoning/, /third business day/,
      /2705180370, Class A/, /Home Improvement \(HIC\)/, /must be in writing and signed by all parties/, /Recovery Fund.*\(804\) 367-1559/]) expect(t).toMatch(re);
    expect(t).not.toMatch(/DRAFT/);
  });
  it('states the down payment even when there is none, and at closing', () => {
    const rows = (p: Partial<Work>) => doc(p).blocks.flatMap(b => b.tag === 'total' && b.kind === 'row' ? [`${b.text} ${b.right}`] : []);
    expect(rows({ closing: true })).toEqual(expect.arrayContaining(['Down payment $0.00', expect.stringMatching(/^Due at closing/)]));
    const d = doc({ packaging: undefined });
    if (d.choice) { const k = [d.choice.packages[0].key]; expect(serverChosen(d.blocks as Block[], d.choice as Choice, k).filter(b => b.tag).map(b => [b.text, b.right])).toEqual(chosenBlocks(d, k).filter(b => b.tag).map(b => [b.text, b.kind === 'row' ? b.right : undefined])); }
    expect(d.choice).toBeTruthy();
  });
  it('last day to cancel skips weekends and federal holidays', () => {
    expect(cancelBy(new Date('2026-12-29T15:00:00Z'))).toBe('January 4, 2027'); // Tue; Wed, Thu, (New Year's), Mon
    expect(cancelBy(new Date('2027-01-05T03:00:00Z'))).toBe('January 7, 2027'); // still Monday the 4th in Virginia
    expect(cancelBy(new Date('2027-01-14T15:00:00Z'))).toBe('January 20, 2027'); // MLK Day
    expect(cancelBy(new Date('2027-07-01T15:00:00Z'))).toBe('July 7, 2027'); // July 4 is a Sunday, observed Monday
    expect(cancelBy(new Date('2027-11-23T15:00:00Z'))).toBe('November 29, 2027'); // Thanksgiving
  });
  it('dates count from the signature, not from when it was sent', () => {
    expect(workDates(new Date('2026-12-29T15:00:00Z'), { startWeeks: 3, workDays: 3 })).toEqual({ start: 'January 19, 2027', done: 'January 21, 2027' });
    const d = doc(), s = stampSchedule(d.blocks, d.contract!, new Date('2027-01-20T15:00:00Z'), true).find(b => b.tag === 'schedule')!;
    expect(s.text).toContain('February 10, 2027'); expect(s.text).not.toContain('If signed');
  });
  it('the notice is filled in once signed', () => {
    const n = noticeOfCancellation('Talent Termite LLC', 'x', new Date('2026-12-29T15:00:00Z')).join(' ');
    expect(n).toContain('Date of transaction: December 29, 2026'); expect(n).toContain('MIDNIGHT OF January 4, 2027');
  });
});
