// Permit fee (Nathan 2026-12-18): any proposal with pier work or a beam replacement gets a $500
// "Pull Permit" line automatically. The rep can't take it off while that work is on the proposal,
// and it comes off by itself when the last pier or beam replacement is removed.
// The price comes from the price book (Prices editor), $500 as of 2026-12-18.

export const PULL_PERMIT = 'Pull Permit';
/** The item's name before 2026-12-18 ($800 "Permit"); a device with cached prices may still have it. */
const OLD_PERMIT = 'Permit';
export const isPermitItem = (name: string) => name === PULL_PERMIT || name === OLD_PERMIT;

/** Pier items (shim, rebuild, push pier...) and the Beam item when it's a replacement (the default). */
export function needsPermit(name: string, variant?: string): boolean {
  if (/\bpiers?\b/i.test(name)) return true;
  return name === 'Beam' && (variant ?? 'replace') === 'replace';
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
