// Groups the rep's selected work into customer-facing packages, so the proposal shows a scope
// story and one price instead of a price per item (customers can't cherry-pick).
// Packaging is automatic (rules below) and works offline; the rep can rename a package or move a
// line to another package.
import type { BookItem } from './priceBook';
import { lineTotal, recurringSummary } from './pricing';
import { variantDescription } from './variants';

export type PackageKey = 'structural' | 'water' | 'moisture' | 'exterior' | 'termite' | 'attic' | 'ongoing';
/** A built-in package, or a bundle the price editors set up ("b:<bundle id>", Nathan 2026-12-18). */
export type PkgKey = PackageKey | `b:${string}`;
export const isBundleKey = (k: string): k is `b:${string}` => k.startsWith('b:');

export const PACKAGE_DEFS: Record<PackageKey, { name: string; pitch: string; order: number }> = {
  structural: { order: 1, name: 'Structural Repair Package', pitch: 'Restores the strength of the framing that supports your floors.' },
  water: { order: 2, name: 'Crawl Space Water Management Package', pitch: 'Captures water and moves it away from your foundation.' },
  moisture: { order: 3, name: 'Crawl Space Moisture Control Package', pitch: 'Keeps humidity down to protect wood, stop odors, and discourage pests.' },
  exterior: { order: 4, name: 'Exterior Protection Package', pitch: 'Seals the outside of your home against water and pest entry.' },
  termite: { order: 5, name: 'Termite & Wood Protection Package', pitch: 'Treats and protects your home against termites and wood-destroying organisms.' },
  attic: { order: 6, name: 'Attic Restoration Package', pitch: 'A clean, sealed, properly insulated attic.' },
  ongoing: { order: 7, name: 'Ongoing Protection Plan', pitch: 'Year-round service that keeps your home protected after the work is done.' },
};

/** The line under a package name, fitted to what is in it (Ricky Schmitt 2026-12-28): exclusion alone doesn't keep water
 *  out, and a soil treatment alone treats termites, not every wood-destroying organism. */
export function autoPitch(key: PackageKey, ls: Pick<PkgLine, 'item'>[]): string {
  const names = ls.map(l => l.item.name.toLowerCase());
  if (key === 'exterior' && !names.some(n => /drip edge|siding shield|gutter|downspout/.test(n))) return 'Seals the outside of your home against pest entry.';
  if (key === 'termite') {
    const termite = names.some(n => /termit|sentricon|soil pre/.test(n));
    const wood = names.some(n => /fungus|beetle|bora|wood decay/.test(n));
    if (termite && !wood) return 'Treats your home for subterranean termites.';
    if (!termite) return 'Treats and protects your home against pests.';
  }
  return PACKAGE_DEFS[key].pitch;
}

/** Which package an item belongs in by default. */
export function packageFor(item: Pick<BookItem, 'section' | 'name'>): PackageKey {
  const n = item.name.toLowerCase();
  if (item.section === 'recurring') return 'ongoing';
  if (item.section === 'attic') return 'attic';
  if (item.section === 'foundation') return 'structural';
  // Rodent exclusion and vinyl corner sealing are pest items but outside work, not termite work (Ricky Schmitt 2026-12-28).
  if (/drip edge|siding shield|screen crawl vents|exclusion|vinyl corner/.test(n)) return 'exterior';
  if (item.section === 'pest') return 'termite';
  if (/french drain|sump pump/.test(n)) return 'water';
  return 'moisture';
}

export type Packaging = {
  names: Partial<Record<PkgKey, string>>;       // rep renames
  pitches?: Partial<Record<PkgKey, string>>;    // rep's own words under the package name (Ricky Schmitt 2026-12-28)
  moves: Record<string, PkgKey>;                 // line key -> package, when the rep moves a line (or added a bundle)
  bundles?: Record<string, { name: string; pitch: string | null }>; // bundle packages on this proposal, by key
  combineWater: boolean;                         // fold water management into moisture control
  showPackagePrices: boolean;                    // default: one total only
  declined?: PkgKey[];                       // whole packages the customer chose to leave out (Nathan 2026-12-03)
};
export const defaultPackaging = (): Packaging => ({ names: {}, moves: {}, combineWater: true, showPackagePrices: false });

export type PkgLine = { key: string; item: BookItem; qty: number; variant?: string; note?: string };
export type Package = {
  key: PkgKey; name: string; pitch: string;
  lines: PkgLine[]; scope: string[];
  price: number;                        // one-time and start-up charges
  recurring: Record<string, number>;    // ongoing charges by interval (month, quarter, ...)
  warranties: string[];
};

const fmtQty = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 1 });
const UNIT: Record<string, string> = { sf: 'sq ft', lf: 'linear ft', hour: 'hours' };

/** One scope bullet per line, written for the customer (no prices). Uses the item's scope description when it has one. */
export function scopeText(l: PkgLine): string {
  const { item, qty } = l;
  let q = '';
  if (item.section !== 'recurring') {
    if (item.unit === 'sf' || item.unit === 'lf' || item.unit === 'hour') q = `${fmtQty(qty)} ${UNIT[item.unit]}`;
    else if (item.unit === 'each' && (qty !== 1 || /joist|sill|band board|beam|girder|subfloor/i.test(item.name))) q = `qty ${fmtQty(qty)}`; // woodwork always says how many (Nathan 2026-12-15)
  }
  // Hourly work prints the rep's own description of the work (Nathan 2026-12-04).
  const desc = ((item.unit === 'hour' || item.name === 'Custom item') && l.note?.trim() ? l.note.trim().replace(/([^.!?])$/, '$1.') : null) ?? variantDescription(item.name, l.variant) ?? item.description;
  // quantity goes at the end of the first sentence
  if (desc) return q ? (/\.(\s|$)/.test(desc) ? desc.replace(/\.(\s|$)/, ` (${q}).$1`) : `${desc} (${q}).`) : desc;
  return item.name + (q ? ` (${q})` : '');
}

/** recurringOffPct: military takes 10% off recurring charges too (Nathan 2026-12-04). */
export function buildPackages(lines: PkgLine[], p: Packaging, recurringOffPct = 0): Package[] {
  const groups = new Map<PkgKey, PkgLine[]>();
  for (const l of lines) {
    let k: PkgKey = p.moves[l.key] ?? packageFor(l.item);
    if (isBundleKey(k) && !p.bundles?.[k]) k = packageFor(l.item); // bundle no longer on this proposal
    if (k === 'water' && p.combineWater && !p.moves[l.key]) k = 'moisture';
    groups.set(k, [...(groups.get(k) ?? []), l]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (isBundleKey(a) ? 0 : PACKAGE_DEFS[a].order) - (isBundleKey(b) ? 0 : PACKAGE_DEFS[b].order))
    .map(([key, ls]) => {
      const hasWater = ls.some(l => packageFor(l.item) === 'water');
      const bundle = isBundleKey(key) ? p.bundles![key] : null;
      const def = bundle ? { name: bundle.name, pitch: bundle.pitch ?? '' } : PACKAGE_DEFS[key as PackageKey];
      const autoName = key === 'moisture' && hasWater ? 'Crawl Space Waterproofing & Moisture Control Package' : def.name;
      const warranties = key === 'ongoing' || ls.every(l => l.item.section === 'recurring') ? [] : ['1-year workmanship warranty'];
      if (ls.some(l => /^(dehumidifier|full encapsulation)/i.test(l.item.name))) warranties.push('Aprilaire 5-year dehumidifier warranty');
      return {
        key, name: p.names[key]?.trim() || autoName, pitch: p.pitches?.[key]?.trim() || (bundle ? def.pitch : autoPitch(key as PackageKey, ls)), lines: ls,
        scope: ls.map(scopeText),
        price: Math.round(ls.reduce((s, l) => s + lineTotal({ item: l.item, qty: l.qty }), 0) * 100) / 100,
        recurring: recurringSummary(ls.map(l => l.item), recurringOffPct),
        warranties,
      };
    });
}
