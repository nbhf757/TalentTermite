import { describe, expect, it } from 'vitest';
import fallback from '../data/fallback_prices.json';
import type { PriceBook } from './priceBook';
import { proposalView } from './proposalDoc';
import { emptyWork, workIsSellable, type Work } from '../screens/WorkScreen';

const items = [...(fallback as { items: PriceBook['items'] }).items,
  { ...(fallback as { items: PriceBook['items'] }).items.find(i => i.name === 'Misc Hourly Work')!, id: 'fallback:Hourly Work (Moisture)', name: 'Hourly Work (Moisture)', section: 'moisture' as const }];
const book: PriceBook = { items, source: 'cache', loadedAt: null };
const totals = { perimeterLf: 0, interiorSf: 0, atticSf: 0, exteriorLf: 0 };
const hourly = (note: string, rate?: number): Work => ({ ...emptyWork(), lines: [{ key: 'h', itemId: 'fallback:Hourly Work (Moisture)', qty: 3, note, hourlyRate: rate ?? null }] });

describe('hourly work per category (Nathan 2026-12-04)', () => {
  it('uses the hours, the rep rate and the rep description', () => {
    const v = proposalView({ book, totals, work: hourly('Haul out old ductwork', 175) });
    expect(v.quote.total).toBe(525);
    expect(v.packages[0].key).toBe('moisture');
    expect(v.packages[0].scope[0]).toBe('Haul out old ductwork (3 hours).');
  });
  it('book rate when the rep leaves it blank, and a description is required', () => {
    expect(proposalView({ book, totals, work: hourly('Clean up') }).quote.total).toBe(675);
    expect(workIsSellable(hourly(''), book, totals).problems).toContain('Describe each hourly work line.');
  });
});

describe('band board (Nathan 2026-12-04)', () => {
  const bb = items.find(i => i.name === 'Band Board (minimum 3 sections)')!;
  const total = (qty: number) => proposalView({ book, totals, work: { ...emptyWork(), lines: [{ key: 'b', itemId: bb.id, qty }] } }).quote.total;
  it('is $75 a section with a $225 minimum', () => {
    expect([total(2), total(3), total(4), total(6)]).toEqual([225, 225, 300, 450]);
  });
});
