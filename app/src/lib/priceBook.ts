// Price book with offline fallback, in order of preference:
// 1. live from Supabase (signed in + online), saved to the device cache
// 2. the device cache from the last successful load
// Prices are never bundled into the public app code: a device needs one online sign-in to get them.
import type { PriceItem } from './pricing';
import { supabase } from './supabase';

export type BookItem = PriceItem & {
  recurring_price: number | null;
  recurring_interval: 'month' | 'quarter' | 'year' | 'service' | null;
  description: string | null;
  rep_notes: string | null;
  sort_order: number;
  /** Real estate price (WDIs and repair proposals paid at closing), when it differs (Nathan 2026-12-15). */
  re_unit_price?: number | null;
  /** Only offered on real estate work (Sentricon RE). */
  re_only?: boolean;
};
export type BookSource = 'live' | 'cache' | 'none';
/** A package the price editors set up (Ricky's feedback, Nathan 2026-12-18): the rep adds every item with one tap and
 *  the customer sees one package with one price. Items keep their book prices. */
export type Bundle = { id: string; name: string; pitch: string | null; item_ids: string[]; sort_order: number };
export type PriceBook = { items: BookItem[]; source: BookSource; loadedAt: string | null; bundles?: Bundle[];
  /** Set by bookFor: this is real estate work, so the staked vapor barrier is allowed. */
  realEstate?: boolean };

const CACHE_KEY = 'talent.priceBook.v1';

export const emptyBook = (): PriceBook => ({ items: [], source: 'none', loadedAt: null });

function readCache(): PriceBook | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as { items: BookItem[]; loadedAt: string; bundles?: Bundle[] };
    return c.items?.length ? { items: c.items, source: 'cache', loadedAt: c.loadedAt, bundles: c.bundles ?? [] } : null;
  } catch { return null; }
}

export async function loadPriceBook(): Promise<PriceBook> {
  if (supabase && navigator.onLine) {
    const { data, error } = await supabase.from('price_items')
      .select('id,section,name,unit,qty_source,waste_factor,unit_price,min_price,initial_price,recurring_price,recurring_interval,description,rep_notes,sort_order,re_unit_price,re_only')
      .eq('active', true).order('sort_order');
    if (!error && data?.length) {
      const items = data.map(d => ({
        ...d, waste_factor: Number(d.waste_factor ?? 1), unit_price: Number(d.unit_price),
        min_price: d.min_price == null ? null : Number(d.min_price),
        initial_price: d.initial_price == null ? null : Number(d.initial_price),
        recurring_price: d.recurring_price == null ? null : Number(d.recurring_price),
        re_unit_price: d.re_unit_price == null ? null : Number(d.re_unit_price),
      })) as BookItem[];
      const loadedAt = new Date().toISOString();
      const { data: b } = await supabase.from('bundles').select('id,name,pitch,item_ids,sort_order').eq('active', true).order('sort_order');
      const bundles = (b ?? []) as Bundle[];
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ items, loadedAt, bundles })); } catch { /* storage full or blocked */ }
      return { items, source: 'live', loadedAt, bundles };
    }
  }
  return readCache() ?? emptyBook();
}

/** The book for real estate work (a WDI, or a repair proposal paid at closing): RE prices where set, and the RE-only
 *  items (Sentricon RE). Otherwise the regular book without the RE-only items (Nathan 2026-12-15). */
export function bookFor(book: PriceBook, realEstate: boolean): PriceBook {
  const items = realEstate
    ? book.items.map(i => (i.re_unit_price != null ? { ...i, unit_price: i.re_unit_price } : i))
    : book.items.filter(i => !i.re_only);
  return { ...book, items, realEstate };
}
