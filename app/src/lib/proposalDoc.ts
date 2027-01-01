// The signed proposal as plain text blocks, built from the same inputs as the Proposal screen.
// The server renders these blocks into the PDF the customer receives, so the PDF says what the screen said.
import { measuredText, type Totals } from './footprint';
import type { PriceBook } from './priceBook';
import { DEPOSIT_PCT, DEPOSIT_THRESHOLD, MILITARY_PCT, defaultQty, discountLabel, downPayment, lineTotal, recurringAfter, recurringSummary, withOverride } from './pricing';
import type { Suggestion } from './suggestions';
import { COMPANY, DRYING_WOOD_TERM, FINANCING, INTRO, TERMS, WARRANTY, notices } from './terms';
import { CONTRACT_VERSION, cleanTimeline, scheduleTerm, type Contract } from './contract';
import { buildPackages, defaultPackaging } from './packages';
import { noDownNeeded, workIsSellable, type Work } from '../screens/WorkScreen';
import { encapsulationIncludes, isEncapsulation } from './variants';
import { FINANCING_QR } from './financingQr';
import type { CrewMap } from './crewMarks';
import type { Scene } from './crawl3d';
import { BRANDS, type Brand, type Customer } from '../screens/CustomerScreen';
import { LOGOS } from './logos';
import { pickedForItem, type DocPhoto, type Photo } from './pastWork';
import { HEADING, repPhotoBlocks } from './repPhotos';

export type PaymentMethod = '' | 'check_cash' | 'card' | 'finance_sac' | 'finance_5yr';
export const METHOD_LABEL: Record<Exclude<PaymentMethod, ''>, string> = {
  check_cash: 'Check or cash', card: 'Card (FieldRoutes Payments)',
  finance_sac: FINANCING.sameAsCash, finance_5yr: FINANCING.fiveYear,
};

export type DocBlock = (
  | { kind: 'h'; text: string }          // section heading
  | { kind: 'sub'; text: string }        // package title
  | { kind: 'p'; text: string }
  | { kind: 'small'; text: string }
  | { kind: 'alert'; text: string }       // boxed, bold warning the reader can't miss (WDI report, Nathan 2026-12-15)
  | { kind: 'li'; text: string }
  | { kind: 'row'; text: string; right: string; bold?: boolean }
  | { kind: 'qr'; text: string; png: string }    // base64 PNG with a caption
  | { kind: 'plan'; text: string; map: CrewMap } // the foundation drawing with the rep's marks
  | { kind: 'photo'; text: string; photos: DocPhoto[] } // past-work photos under the item they go with (Nathan 2026-12-10)
  | { kind: 'seen'; text: string; photos: DocPhoto[] }  // rep's own photos of this home, note under each (Nathan 2026-12-15)
) & {
  pkg?: string;                          // belongs to this package (customer can leave whole packages out)
  tag?: 'total' | 'declined' | 'schedule'; // price summary rows / the "not included" note, rebuilt when packages are left out; start and completion dates, set again at signing
};

/** What the customer may leave out when signing from the email link: whole packages only, never single lines. */
export type DocChoice = {
  packages: { key: string; name: string; price: number; recurring: Record<string, number> }[];
  discountPct: number; downPct: number; military: boolean;
  /** No 25% minimum (financed or paid at closing), and "due at closing" wording (Nathan 2026-12-15). */
  noDown?: boolean; closing?: boolean;
};

export type ProposalDoc = {
  brand: string; company: typeof COMPANY;
  logo?: string;                         // base64 PNG for the PDF header
  customerLines: string[];               // name, address, phone/email
  date: string; blocks: DocBlock[];
  choice?: DocChoice;                    // only when there are 2+ packages
  contract?: Contract;                   // Virginia contract terms: timeline and what the customer acknowledged (Nathan 2026-12-29)
  crawl3d?: Scene;                       // the 3D crawl space for the customer's link, when the rep included it (Nathan 2026-12-24)
  education?: string[];                  // educational content ids, attached after the last page (Nathan 2026-12-04)
};

export const INTERVAL: Record<string, string> = { month: 'per month', quarter: 'per quarter', year: 'per year', service: 'per service' };
export const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

export type ProposalInput = {
  brand: Brand; customer: Customer; book: PriceBook; totals: Totals; work: Work;
  suggestions: Suggestion[]; comments: string; method: PaymentMethod;
  /** The drawing, shown after Recommended Solutions (Nathan 2026-12-04). */
  plan?: CrewMap | null;
  /** Past-work photos synced from SharePoint (Nathan 2026-12-10): the ones the rep picked go under their item. */
  photos?: Photo[];
  /** Signed: the start and completion dates are final. */
  signed?: boolean;
};

/** Everything the screen and the PDF both need. */
export function proposalView({ book, totals, work, method }: Pick<ProposalInput, 'book' | 'totals' | 'work'> & { method?: PaymentMethod }) {
  const byId = new Map(book.items.map(i => [i.id, i]));
  const allLines = work.lines.flatMap(l => {
    const book = byId.get(l.itemId); if (!book) return [];
    const item = withOverride(book, l), qty = l.qty ?? defaultQty(item, totals);
    return [{ key: l.key, item, qty, variant: l.variant, note: l.note }];
  });
  const packaging = work.packaging ?? defaultPackaging();
  const recurringOff = work.military ? MILITARY_PCT : 0;
  const allPackages = buildPackages(allLines, packaging, recurringOff);
  // The customer can leave whole packages out (never single lines). Prices, discount and down payment follow what is kept.
  const out = new Set(packaging.declined ?? []);
  const packages = allPackages.filter(p => !out.has(p.key));
  const declined = allPackages.filter(p => out.has(p.key));
  const keep = new Set(packages.flatMap(p => p.lines.map(l => l.key)));
  const lines = allLines.filter(l => keep.has(l.key));
  const noDown = noDownNeeded(work, method);
  let { quote, down, problems } = workIsSellable(work, book, totals, method);
  const fullTotal = quote.total; // with every package, so leaving one out does not take the 3D view away
  if (declined.length) {
    if (!packages.length) problems = [...problems, 'Keep at least one package.'];
    else {
      const kept = { ...work, lines: work.lines.filter(l => keep.has(l.key)) };
      const first = workIsSellable({ ...kept, down: { pct: down.pct } }, book, totals, method);
      ({ quote, down, problems } = workIsSellable({ ...kept, down: { pct: keptDownPct(down.pct, first.quote.total, noDown) } }, book, totals, method));
    }
  }
  const ongoing = recurringSummary(lines.map(l => l.item), recurringOff);
  const hasAprilaire = lines.some(l => /^(Dehumidifier|Full Encapsulation)/.test(l.item.name));
  const terms = [...TERMS, ...(hasAprilaire ? [DRYING_WOOD_TERM] : [])];
  return { lines, packaging, allPackages, packages, declined, quote, fullTotal, down, problems, ongoing, hasAprilaire, terms, recurringOff, noDown, closing: !!work.closing };
}

const r2 = (n: number) => Math.round(n * 100) / 100;
/** Down payment % once packages are left out: the rep's %, but never under 25% on jobs over $4,000 (unless financed
 *  or paid at closing). */
export const keptDownPct = (repPct: number, total: number, noDown = false) => (total > DEPOSIT_THRESHOLD && !noDown ? Math.max(repPct, DEPOSIT_PCT) : repPct);

/** Totals for the packages the customer kept (same math as quote(); the server repeats it). */
export function choiceTotals(c: DocChoice, declined: string[]) {
  const kept = c.packages.filter(p => !declined.includes(p.key));
  const subtotal = r2(kept.reduce((s, p) => s + p.price, 0));
  const discountAmount = r2(subtotal * c.discountPct / 100);
  const total = r2(subtotal - discountAmount);
  const down = downPayment(total, { pct: keptDownPct(c.downPct, total, !!c.noDown) });
  return { subtotal, discountPct: c.discountPct, discountAmount, total, down, closing: !!c.closing, ongoing: recurringSummary(kept.flatMap(p =>
    Object.entries(p.recurring).map(([k, v]) => ({ recurring_price: v, recurring_interval: k })))) };
}

/** The price summary rows. */
export function totalBlocks(t: { subtotal: number; discountPct: number; discountAmount: number; total: number; ongoing: Record<string, number>; down: { amount: number; pct: number; balance: number }; closing?: boolean }, military: boolean): DocBlock[] {
  const b: DocBlock[] = [];
  if (t.discountAmount > 0) {
    b.push({ kind: 'row', text: 'Plan value', right: money(t.subtotal) });
    b.push({ kind: 'row', text: discountLabel(t.discountPct, military), right: `-${money(t.discountAmount)}` });
  }
  b.push({ kind: 'row', text: totalLabel(t.ongoing), right: money(t.total), bold: true });
  for (const [k, amt] of Object.entries(t.ongoing)) b.push({ kind: 'row', text: ONGOING_LABEL, right: `${money(amt)} ${INTERVAL[k]}` });
  // Virginia wants a specific statement of the down payment, even when there is none (Nathan 2026-12-29).
  if (t.total > 0) {
    b.push({ kind: 'row', text: t.down.amount > 0 ? `Down payment (${t.down.pct}%)` : 'Down payment', right: money(t.down.amount) });
    b.push({ kind: 'row', text: t.closing ? 'Due at closing' : 'Balance at completion', right: money(t.down.balance) });
  }
  return b.map(x => ({ ...x, tag: 'total' as const }));
}
export const declinedText = (names: string[]) => `Not included at this time (customer's choice): ${names.join(', ')}.`;

/** The blocks with the customer's package choices applied: left-out packages show only their (unchecked) title,
 *  and the price rows are recalculated for what is kept. */
export function chosenBlocks(doc: ProposalDoc, declined: string[]): DocBlock[] {
  if (!doc.choice || !declined.length) return doc.blocks;
  const t = choiceTotals(doc.choice, declined);
  const names = doc.choice.packages.filter(p => declined.includes(p.key)).map(p => p.name);
  const out: DocBlock[] = [];
  let placed = false;
  for (const b of doc.blocks) {
    if (b.tag === 'declined') continue;
    if (b.tag === 'total') {
      if (!placed) { out.push(...totalBlocks(t, doc.choice.military), { kind: 'small', text: declinedText(names), tag: 'declined' }); placed = true; }
      continue;
    }
    if (b.pkg && declined.includes(b.pkg) && b.kind !== 'sub') continue;
    out.push(b);
  }
  return out;
}

/** The customer picked financing for the whole job on the emailed page, so no down payment is due (Nathan 2026-12-15).
 *  Same as financedBlocks in submit-proposal/choice.ts, which puts it in the signed copy. */
export function financedBlocks(blocks: DocBlock[]): DocBlock[] {
  const total = blocks.find(b => b.kind === 'row' && b.tag === 'total' && b.bold);
  if (total?.kind !== 'row') return blocks;
  return blocks.map(b => b.kind !== 'row' || b.tag !== 'total' ? b
    : b.text.startsWith('Down payment') ? { ...b, text: 'Down payment', right: money(0) }
    : b.text === 'Balance at completion' ? { ...b, right: total.right } : b);
}

/** Package price for the customer: "$979.00 to start + $99.00 per month", or just the one price when nothing recurs. */
export function packagePriceText(p: { price: number; recurring: Record<string, number> }) {
  const ongoing = Object.entries(p.recurring).map(([k, amt]) => `${money(amt)} ${INTERVAL[k] ?? ''}`.trim());
  if (!ongoing.length) return money(p.price);
  return p.price > 0 ? `${money(p.price)} to start + ${ongoing.join(' + ')}` : ongoing.join(' + ');
}

/** Label for the total: when there is ongoing service, say the total is only what is due for the work itself. */
export const totalLabel = (ongoing: Record<string, number>) => Object.keys(ongoing).length ? 'Total Investment (one-time and start-up)' : 'Total Investment';
export const ONGOING_LABEL = 'Plus ongoing service';

export function recurringNote(item: { initial_price: number | null; recurring_price: number | null; recurring_interval: string | null }, offPct = 0) {
  if (item.recurring_price == null) return '';
  return `${item.initial_price != null ? `${money(item.initial_price)} to start, then ` : ''}${money(recurringAfter(item.recurring_price, offPct))} ${INTERVAL[item.recurring_interval ?? ''] ?? ''}`.trim();
}

export function buildProposalDoc(input: ProposalInput, now = new Date()): ProposalDoc {
  const { customer: c, suggestions, comments, totals, method } = input;
  const v = proposalView(input);
  const b: DocBlock[] = [];

  b.push({ kind: 'p', text: INTRO });
  if (suggestions.length) {
    b.push({ kind: 'h', text: 'Inspection Findings' });
    // Customer sees the finding only; the suggestion's note is for the rep (Nathan 2026-12-11: no "offer as an option").
    for (const s of suggestions) b.push({ kind: 'li', text: s.reason });
  }
  if (comments.trim()) { b.push({ kind: 'h', text: "Inspector's Notes" }); b.push({ kind: 'p', text: comments.trim() }); }
  // The rep's photos of this home, right after what they found (Nathan 2026-12-15).
  b.push(...repPhotoBlocks(input.work.repPhotos, HEADING.proposal));
  if (totals.perimeterLf > 0) {
    b.push({ kind: 'small', text: measuredText(totals) });
  }

  b.push({ kind: 'h', text: 'Recommended Solutions' });
  for (const p of v.packages) {
    const pb: DocBlock[] = [];
    pb.push({ kind: 'sub', text: v.packaging.showPackagePrices ? `${p.name}  ${packagePriceText(p)}` : p.name });
    pb.push({ kind: 'small', text: p.pitch });
    p.lines.forEach((l, i) => {
      const note = recurringNote(l.item, v.recurringOff);
      pb.push({ kind: 'li', text: p.scope[i] + (note ? ` (${note})` : '') });
      if (isEncapsulation(l.item.name)) pb.push({ kind: 'small', text: encapsulationIncludes(input.work.ventCount) });
      const ph = pickedForItem(input.photos ?? [], l.item.name, input.work.pastWorkPicks?.[l.key]);
      if (ph.length) pb.push({ kind: 'photo', text: '', photos: ph });
    });
    if (p.warranties.length) pb.push({ kind: 'small', text: `Includes: ${p.warranties.join(' | ')}` });
    b.push(...pb.map(x => ({ ...x, pkg: p.key })));
  }
  const q = v.quote;
  b.push(...totalBlocks({ ...q, ongoing: v.ongoing, down: v.down, closing: v.closing }, !!input.work.military));
  if (v.declined.length) b.push({ kind: 'small', text: declinedText(v.declined.map(p => p.name)), tag: 'declined' });

  // The drawing goes after the solutions and before warranty and financing (Nathan 2026-12-04).
  if (input.plan) {
    b.push({ kind: 'h', text: 'Your Foundation Drawing' });
    b.push({ kind: 'plan', text: input.plan.marks.length ? 'Numbers show what we found and where.' : '', map: input.plan });
  }

  b.push({ kind: 'h', text: 'Warranty and Protection' });
  b.push({ kind: 'li', text: WARRANTY.workmanship });
  if (v.hasAprilaire) b.push({ kind: 'li', text: WARRANTY.aprilaire });
  b.push({ kind: 'li', text: `Licensed and insured. ${COMPANY.license}.` });
  for (const n of notices(v.closing)) b.push({ kind: 'small', text: n });

  b.push({ kind: 'h', text: 'Payment' });
  b.push({ kind: 'p', text: method ? METHOD_LABEL[method] : 'Not chosen' });
  if (method.startsWith('finance')) b.push({ kind: 'small', text: FINANCING.note });
  b.push({ kind: 'small', text: `Financing available through Regions Bank. ${FINANCING.apply}` });
  for (const qr of FINANCING_QR) b.push({ kind: 'qr', text: qr.label, png: qr.png });
  b.push({ kind: 'small', text: '*Subject to credit approval.' });

  b.push({ kind: 'h', text: 'Terms and Conditions' });
  const timeline = cleanTimeline(input.work.timeline), sched = scheduleTerm(now, timeline, !!input.signed);
  b.push({ kind: 'small', text: `${sched.title}. ${sched.text}`, tag: sched.tag });
  for (const t of v.terms) b.push({ kind: 'small', text: `${t.title}. ${t.text}` });

  const contact = [c.phone, c.email].filter(Boolean).join(' | ');
  return {
    brand: BRANDS[input.brand], company: COMPANY, logo: LOGOS[input.brand],
    customerLines: [
      `${c.first_name} ${c.last_name}`.trim() + (c.company ? `, ${c.company}` : ''),
      `${c.address}${c.city ? `, ${c.city}` : ''} ${c.state} ${c.zip}`.trim(),
      ...(contact ? [contact] : []),
    ],
    date: now.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
    blocks: b,
    contract: { v: CONTRACT_VERSION, ...timeline },
    ...(input.work.education?.length ? { education: input.work.education.slice(0, 20) } : {}),
    ...(v.packages.length > 1 ? { choice: {
      packages: v.packages.map(p => ({ key: p.key, name: p.name, price: p.price, recurring: p.recurring })),
      discountPct: q.discountPct, downPct: v.down.pct, military: !!input.work.military,
      ...(v.noDown ? { noDown: true } : {}), ...(v.closing ? { closing: true } : {}),
    } } : {}),
  };
}

/** Lines as saved to proposal_lines (prices kept for the office, never shown to the customer). */
export function savedLines(input: Pick<ProposalInput, 'book' | 'totals' | 'work'>) {
  const v = proposalView(input);
  const pkgOf = new Map(v.packages.flatMap(p => p.lines.map((l, i) => [l.key, { name: p.name, scope: p.scope[i] }] as const)));
  return v.lines.map((l, i) => ({
    price_item_id: /^[0-9a-f-]{36}$/.test(l.item.id) ? l.item.id : null,
    section: l.item.section, name: l.item.name + (l.variant ? ` (${l.variant})` : '') + (l.item.section === 'recurring' && l.item.recurring_interval === 'quarter' ? ' (billed quarterly)' : ''),
    description: pkgOf.get(l.key)?.scope ?? l.item.description,
    qty: l.qty, unit: l.item.unit, unit_price: l.item.unit_price,
    line_total: lineTotal({ item: l.item, qty: l.qty }),
    option_group: pkgOf.get(l.key)?.name ?? null, sort_order: i,
  }));
}
