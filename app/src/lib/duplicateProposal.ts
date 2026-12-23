// Duplicate a proposal (Nathan 2026-12-23): a rep copies a whole saved proposal (customer, drawing, inspection, work,
// photos) and changes something, while the original keeps its number, PDF and signing link. The copy is only a working
// proposal on this device: it has no client_ref, so saving or signing it makes a new proposal with its own number.
import type { Work } from '../screens/WorkScreen';

export type SavedState = { brand?: unknown; customer?: unknown; sections?: unknown; answers?: unknown; comments?: unknown; work?: Work };

/** What a copy was made from: a proposal number, or a saved draft (which has no number). */
export type CopyOf = number | 'draft';
export const copyName = (c: CopyOf) => (c === 'draft' ? 'your draft' : `#${c}`);

/** The saved state to start a copy from. Only what a proposal is made of: never a signature, number or client_ref.
 *  Whoever approved the original's discount did not approve this one, so the rep picks the approver again. */
export function copyState(appDraft: Record<string, unknown>): SavedState {
  const { brand, customer, sections, answers, comments, work } = structuredClone(appDraft) as SavedState;
  const all = { brand, customer, sections, answers, comments, work: work && { ...work, approver: '', topDownAck: false } };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined)) as SavedState;
}

/** Work items on the copy that are no longer in the price book. They can't be priced, so they would drop off silently. */
export function missingItems(lines: { itemId: string }[], bookIds: string[]) {
  if (!bookIds.length) return 0; // prices not loaded yet
  const ids = new Set(bookIds);
  return lines.filter(l => !ids.has(l.itemId)).length;
}
