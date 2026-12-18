// Permit fee (Nathan 2026-12-18): any proposal with pier work, beam work or a Strong Post gets a $500
// "Pull Permit" line automatically. The rep can't take it off while that work is on the proposal,
// and it comes off by itself when the last pier or beam replacement is removed.
// The price comes from the price book (Prices editor), $500 as of 2026-12-18.

export const PULL_PERMIT = 'Pull Permit';
/** The item's name before 2026-12-18 ($800 "Permit"); a device with cached prices may still have it. */
const OLD_PERMIT = 'Permit';
export const isPermitItem = (name: string) => name === PULL_PERMIT || name === OLD_PERMIT;

/** Pier items (shim, rebuild, push pier...), any beam work (replace, reinforce, supplemental) and Strong Post
 *  (Nathan 2026-12-18). variant is kept for callers; every beam variant needs the permit now. */
export function needsPermit(name: string, _variant?: string): boolean { // eslint-disable-line @typescript-eslint/no-unused-vars
  return /\bpiers?\b|\bbeams?\b|\bstrong post\b/i.test(name);
}

type L = { key: string; itemId: string; qty: number | null; variant?: string; autoPermit?: boolean };

/** The lines with the permit added or removed as needed. Returns the same array when nothing changes. */
export function withAutoPermit<T extends L>(lines: T[], nameOf: (itemId: string) => string | undefined,
  permitItemId: string | undefined, newKey: () => string = () => crypto.randomUUID()): T[] {
  const needs = lines.some(l => needsPermit(nameOf(l.itemId) ?? '', l.variant));
  const has = lines.find(l => isPermitItem(nameOf(l.itemId) ?? ''));
  if (needs && !has && permitItemId) return [...lines, { key: newKey(), itemId: permitItemId, qty: 1, autoPermit: true } as T];
  if (!needs && has?.autoPermit) return lines.filter(l => l !== has);
  return lines;
}

/** The permit line can't be removed while pier work or a beam replacement is on the proposal. */
export const permitLocked = (lines: L[], nameOf: (itemId: string) => string | undefined) =>
  lines.some(l => needsPermit(nameOf(l.itemId) ?? '', l.variant));
