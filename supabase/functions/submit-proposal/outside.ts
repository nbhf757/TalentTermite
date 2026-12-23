// Proposals signed outside the app, and opens made by email security scanners (Nathan 2026-12-23).
// Plain checks with no server calls, so they can be tested.

export type OutsideReq = { action: 'record_signed'; proposal_id?: string; pdf?: string; signer?: string; signed_on?: string; method?: string };
type Method = '' | 'check_cash' | 'card' | 'finance_sac' | 'finance_5yr';
const METHODS: string[] = ['', 'check_cash', 'card', 'finance_sac', 'finance_5yr'];
const MAX_PDF = 10_000_000;
const dayET = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

/** Checks what was typed and picked. signedAt is midday Eastern on the day signed (only the date is known), never in the future. */
export function checkOutside(b: OutsideReq, sentAt: string | null, now: Date): { error: string } | { pdf: Uint8Array; signer: string; signedAt: string; method: Method } {
  const signer = String(b.signer ?? '').trim().replace(/\s+/g, ' ');
  if (signer.length < 3 || signer.length > 80) return { error: 'Type who signed it.' };
  const on = String(b.signed_on ?? '');
  const noon = new Date(`${on}T17:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || Number.isNaN(noon.getTime()) || noon.toISOString().slice(0, 10) !== on) return { error: 'Pick the date it was signed.' };
  if (on > dayET(now)) return { error: 'The date signed is in the future.' };
  if (sentAt && on < dayET(new Date(sentAt))) return { error: 'The date signed is before this proposal was made.' };
  const method = String(b.method ?? '');
  if (!METHODS.includes(method)) return { error: 'Pick how they will pay.' };
  if (!b.pdf) return { error: 'Add the signed PDF.' };
  if (b.pdf.length > MAX_PDF * 1.4) return { error: 'That PDF is over 10 MB. Save a smaller copy and try again.' };
  let pdf: Uint8Array;
  try { pdf = Uint8Array.from(atob(b.pdf), c => c.charCodeAt(0)); } catch { return { error: 'Could not read that file.' }; }
  if (pdf.length > MAX_PDF) return { error: 'That PDF is over 10 MB. Save a smaller copy and try again.' };
  // The PDF mark can sit a little way into the file.
  if (!String.fromCharCode(...pdf.subarray(0, 1024)).includes('%PDF-')) return { error: 'That file is not a PDF.' };
  return { pdf, signer, signedAt: new Date(Math.min(noon.getTime(), now.getTime())).toISOString(), method: method as Method };
}

// Microsoft address blocks that opened links by themselves right after an email went through (Dec 18-22 2026: #11, #17, #24, #25).
// Only a backstop: the page itself waits for a tap, scroll or key before it reports an open.
const SCANNERS = [[72, 152], [135, 232]]; // each covers four second numbers: 72.152-72.155, 135.232-135.235
export function isMailScanner(ip: string | null) {
  const p = (ip ?? '').split('.').map(Number);
  return p.length === 4 && SCANNERS.some(([a, b]) => p[0] === a && p[1] >= b && p[1] < b + 4);
}
