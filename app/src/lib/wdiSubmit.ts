// Builds what the server needs to make the WDI PDFs, and sends it (Edge Function submit-wdi).
import type { Answers } from './inspection';
import { proposalView, recurringNote, money, type DocBlock, type ProposalDoc } from './proposalDoc';
import type { PriceBook } from './priceBook';
import type { Totals } from './footprint';
import type { Work } from '../screens/WorkScreen';
import type { Customer } from '../screens/CustomerScreen';
import { COMPANY } from './terms';
import { LOGOS } from './logos';
import { BUCKET_LABEL, REPORT_TEXT, bucketLines, fee, lineLabel, linePrice, orderedBy, repairBlocksSentence, blocksRelocation, listingFindings, mustCheck, priceShown, readingsText, type PricedLine, type Wdi, type WdiRevise } from './wdi';
import { supabase } from './supabase';
import { pickedForItem, type Photo } from './pastWork';
import type { CrewMap } from './crewMarks';
import { HEADING, repPhotoBlocks } from './repPhotos';

export type WdiInput = { wdi: Wdi; customer: Customer; answers: Answers; comments: string; book: PriceBook; totals: Totals; work: Work; inspector: string;
  photos?: Photo[];
  /** The inspector's drawing: on the pre-listing report, and its own PDF on buyer side (Nathan 2026-12-15). */
  plan?: CrewMap | null }; // past-work photos picked on the Work step go under their item (Nathan 2026-12-11)

/** Work lines with their price, for the pre-listing report. */
export function pricedLines(i: Pick<WdiInput, 'book' | 'totals' | 'work'>): PricedLine[] {
  const v = proposalView(i);
  return v.lines.map(l => ({
    key: l.key, item: l.item, qty: l.qty, scope: l.item.description ?? l.item.name,
    price: linePrice(l.item, l.qty), recurring: recurringNote(l.item),
  }));
}

const address = (c: Customer) => [c.address, [c.city, `${c.state} ${c.zip}`.trim()].filter(Boolean).join(', ')].filter(Boolean).join(', ');

/** Report sections that show at least one price, so the office email says the same as the report (Nathan 2026-12-11). */
export function priceSections(i: Pick<WdiInput, 'book' | 'totals' | 'work' | 'wdi'>): ('must' | 'borderline' | 'home')[] {
  const by = bucketLines(pricedLines(i), i.wdi.listing.moves);
  return (['must', 'borderline', 'home'] as const).filter(k => by[k].some(l => priceShown(l.key, k, i.wdi.listing.showPrice)));
}

/** What the office email says about the report, so it never claims prices the report doesn't show (Nathan 2026-12-15). */
export function listingEmailFacts(i: WdiInput) {
  const by = bucketLines(pricedLines(i), i.wdi.listing.moves);
  const chk = mustCheck(i.wdi, i.answers, pricedLines(i));
  const f = listingFindings(i.wdi, i.answers, by.must.map(l => l.item.name));
  const rows = chk.rows.filter(r => !r.dropped);
  return {
    must_items: rows.length,
    must_priced: by.must.length > 0,
    must_notes: rows.some(r => !r.by.length && (r.why || (r.f.termite && chk.termiteWhy))),
    borderline: f.borderline.length + by.borderline.length > 0,
    home_priced: by.home.some(l => priceShown(l.key, 'home', i.wdi.listing.showPrice)),
  };
}

/** The pre-listing report as blocks (the server lays them out like the proposal PDF). */
export function buildListingReport(i: WdiInput, now = new Date(), priced = pricedLines(i)): ProposalDoc {
  const { wdi: w, customer: c, answers } = i;
  const byBucket = bucketLines(priced, w.listing.moves);
  const f = listingFindings(w, answers, byBucket.must.map(l => l.item.name));
  const chk = mustCheck(w, answers, priced);
  const b: DocBlock[] = [];
  b.push({ kind: 'p', text: REPORT_TEXT.intro });
  const photosOf = (l: PricedLine) => { const ph = pickedForItem(i.photos ?? [], l.item.name, i.work.pastWorkPicks?.[l.key]); if (ph.length) b.push({ kind: 'photo', text: '', photos: ph }); };
  const priceList = (title: string, lines: PricedLine[]) => {
    if (!lines.length) return;
    b.push({ kind: 'sub', text: 'Our price to correct' });
    for (const l of lines) { b.push({ kind: 'row', text: lineLabel(l) + (l.recurring ? ` (${l.recurring})` : ''), right: money(l.price) }); photosOf(l); }
    if (lines.length > 1) b.push({ kind: 'row', text: `${title}: total`, right: money(lines.reduce((s, l) => s + l.price, 0)), bold: true });
  };

  // Must fix: every item matches the prices below, or says why it has no price (Nathan 2026-12-15).
  b.push({ kind: 'h', text: REPORT_TEXT.must });
  b.push({ kind: 'small', text: REPORT_TEXT.mustNote });
  const rows = chk.rows.filter(r => !r.dropped);
  if (!rows.length && !byBucket.must.length) b.push({ kind: 'p', text: 'Nothing found that would need to be fixed for a WDI or moisture report.' });
  for (const r of rows) b.push({ kind: 'li', text: !r.by.length && r.why ? `${r.f.text}. Our note: ${r.why}` : r.f.text });
  if (chk.termiteFound && !chk.termiteTreated && chk.termiteWhy) b.push({ kind: 'li', text: `No termite treatment is included. Our note: ${chk.termiteWhy}` });
  priceList(REPORT_TEXT.must, byBucket.must);
  const blocks = repairBlocksSentence(w.moisture);
  if (blocks) { b.push({ kind: 'sub', text: 'Obstructions to repairs' }); b.push({ kind: 'p', text: blocks }); }

  // Borderline: no prices, and the "conditions change" sentence can't be missed (Nathan 2026-12-15).
  b.push({ kind: 'h', text: REPORT_TEXT.borderline });
  b.push({ kind: 'small', text: REPORT_TEXT.borderlineNote });
  b.push({ kind: 'alert', text: REPORT_TEXT.borderlineAlert });
  if (!f.borderline.length && !byBucket.borderline.length) b.push({ kind: 'p', text: 'No borderline items found.' });
  for (const x of f.borderline) b.push({ kind: 'li', text: x });
  if (byBucket.borderline.length) {
    b.push({ kind: 'sub', text: REPORT_TEXT.borderlineFixes });
    for (const l of byBucket.borderline) { b.push({ kind: 'li', text: lineLabel(l) }); photosOf(l); }
  }

  // Home inspector: priced only where the inspector ticked "Show price" (Nathan 2026-12-11).
  b.push({ kind: 'h', text: REPORT_TEXT.home });
  b.push({ kind: 'small', text: REPORT_TEXT.homeNote });
  if (!f.home.length && !byBucket.home.length) b.push({ kind: 'p', text: 'Nothing else stood out.' });
  for (const x of f.home) b.push({ kind: 'li', text: x });
  const homePriced = byBucket.home.filter(l => priceShown(l.key, 'home', w.listing.showPrice));
  for (const l of byBucket.home) if (!homePriced.includes(l)) { b.push({ kind: 'li', text: `${lineLabel(l)}: call us for a price` }); photosOf(l); }
  priceList(REPORT_TEXT.home, homePriced);

  if (i.plan) { b.push({ kind: 'h', text: 'Inspection Drawing' }); b.push({ kind: 'plan', text: i.plan.marks.length ? 'Marks show what we found and where.' : '', map: i.plan }); }

  b.push(...repPhotoBlocks(i.work.repPhotos, HEADING.report)); // the inspector's own photos with notes (Nathan 2026-12-15)
  if (i.comments.trim()) { b.push({ kind: 'h', text: "Inspector's Notes" }); b.push({ kind: 'p', text: i.comments.trim() }); }
  if (byBucket.must.length || homePriced.length) b.push({ kind: 'small', text: REPORT_TEXT.prices });
  b.push({ kind: 'h', text: 'Please Note' });
  b.push({ kind: 'small', text: REPORT_TEXT.disclaimer });
  b.push({ kind: 'small', text: `Inspected by ${i.inspector}, license ${w.license.trim()}. Questions? Call ${COMPANY.phone} or email ${COMPANY.email}.` });
  return {
    brand: 'Talent Pest Control', company: COMPANY, logo: LOGOS.talent_pest,
    customerLines: [
      REPORT_TEXT.title,
      address(c),
      ...(w.agent.name.trim() ? [`Prepared for ${w.agent.name.trim()}`] : []),
    ],
    date: now.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
    blocks: b,
  };
}

/** Buyer side: the drawing on its own page, attached with the forms. */
export function buildDrawingDoc(i: WdiInput, now = new Date()): ProposalDoc {
  return {
    brand: 'Talent Pest Control', company: COMPANY, logo: LOGOS.talent_pest,
    customerLines: ['Inspection Drawing', address(i.customer)],
    date: now.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
    blocks: [{ kind: 'plan', text: i.plan?.marks.length ? 'Marks show what we found and where.' : '', map: i.plan! }],
  };
}

export function buildWdiSubmission(i: WdiInput, now = new Date()) {
  const w = i.wdi;
  const day = now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); // YYYY-MM-DD
  const m = w.moisture;
  const moistureComments = [readingsText(m), m.comments.trim(), repairBlocksSentence(m)].filter(Boolean).join(' ');
  return {
    client_ref: w.clientRef!,
    companycam: w.companycam ? { project: w.companycam.project.trim() || null, all: w.companycam.all } : null,
    kind: w.kind,
    customer: i.customer,
    inspected_on: w.revise?.inspectedOn ?? day,
    inspector_license: w.revise?.license ?? w.license.trim(),
    ordered_by: orderedBy(w) || null,
    condo: w.kind === 'buyer' && !!w.condo,
    agent: { name: w.agent.name.trim() || null, email: w.agent.email.trim() || null, phone: w.agent.phone.trim() || null },
    fee: fee(w), fee_note: w.feeNote.trim() || null,
    npma: w.npma,
    moisture: { ...m, comments: moistureComments, blocksRepairs: !!m.blocksRepairs || blocksRelocation(m), repair_blocks: repairBlocksSentence(m) || null },
    report: w.kind === 'prelisting' ? buildListingReport(i, now) : null,
    drawing: w.kind === 'buyer' && i.plan ? buildDrawingDoc(i, now) : null,
    price_sections: w.kind === 'prelisting' ? priceSections(i) : null,
    listing_email: w.kind === 'prelisting' ? listingEmailFacts(i) : null,
    education: w.kind === 'prelisting' ? (i.work.education ?? []) : [], // attached after the pre-listing report (Nathan 2026-12-11)
    answers: w.kind === 'prelisting' ? Object.entries(i.answers).map(([point_key, a]) => ({ point_key, answer: a.value, notes: a.note ?? null })) : null,
    email_to: [
      ...(w.emailAgent && w.agent.email.trim() ? [w.agent.email.trim()] : []),
      ...(w.emailCustomer && i.customer.email.trim() ? [i.customer.email.trim()] : []),
    ],
    signature: w.revise ? null : w.sig,
    app_draft: { v: 1, wdi: { ...w, sig: null, send: undefined, revise: undefined, clientRef: undefined }, customer: i.customer, answers: i.answers, comments: i.comments, work: i.work } as Record<string, unknown>,
    ...(w.revise ? { revise_of: w.revise.id, revise_reason: w.revise.reason.trim() } : {}),
  };
}

export type WdiResult = { id: string; number: number; revision?: number; draft_to: string[]; email_note?: string; fr_docs: number; fr_note?: string };

export async function submitWdi(payload: ReturnType<typeof buildWdiSubmission>): Promise<WdiResult> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Error("You're offline. Tap Send again when you have signal.");
  const { data, error } = await supabase.functions.invoke('submit-wdi', { body: payload });
  if (error) {
    let msg = error.message;
    try { const body = await (error as { context?: Response }).context?.json(); if (body?.error) msg = body.error; } catch { /* keep message */ }
    throw new Error(msg);
  }
  return data as WdiResult;
}

export { BUCKET_LABEL };

// ---------- saved WDIs (office: correct and re-issue) ----------
export type SavedWdi = {
  id: string; number: number; kind: 'prelisting' | 'buyer'; inspector_name: string; inspector_license: string; inspected_on: string;
  agent_name: string | null; revision: number; revised_at: string | null; created_at: string; app_draft: Record<string, unknown> | null;
  customers: { first_name: string | null; last_name: string | null; address: string | null; city: string | null } | null;
};

export async function loadSavedWdis(limit = 200): Promise<SavedWdi[]> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.from('wdi_inspections')
    .select('id, number, kind, inspector_name, inspector_license, inspected_on, agent_name, revision, revised_at, created_at, app_draft, customers(first_name, last_name, address, city)')
    .order('number', { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as SavedWdi[];
}

/** Matches a saved WDI against what the office typed (number, address, customer, agent or inspector). */
export function matchesWdi(r: SavedWdi, q: string) {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  const c = r.customers;
  return [String(r.number), c?.address, c?.city, c?.first_name, c?.last_name, r.agent_name, r.inspector_name]
    .some(v => (v ?? '').toLowerCase().includes(t));
}

/** The app state to load when the office corrects a saved WDI. Null when the WDI has no saved app copy. */
export function reviseDraft(r: SavedWdi) {
  const d = r.app_draft as { wdi?: Wdi; customer?: Customer; answers?: Answers; comments?: string; work?: Work } | null;
  if (!d?.wdi || !d.customer) return null;
  const revise: WdiRevise = { id: r.id, number: r.number, inspector: r.inspector_name, license: r.inspector_license, inspectedOn: r.inspected_on, revision: r.revision + 1, reason: '' };
  return {
    wdi: { ...d.wdi, on: true, sig: null, send: undefined, clientRef: undefined, license: r.inspector_license, revise } as Wdi,
    customer: d.customer, answers: d.answers ?? {}, comments: d.comments ?? '', work: d.work,
  };
}
