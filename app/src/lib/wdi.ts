// WDI inspections (Nathan 2026-12-03). The inspector fills in the NPMA-33 and the Moisture form here and signs once;
// the server makes the PDFs, uploads them to FieldRoutes and emails them. Pre-listing also gets the 27-point and a
// report for the listing agent: must fix for the WDI, borderline, and things a home inspector may flag, with prices.
// Always Talent Pest Control. Fee $110 buyer side, $55 pre-listing (Nathan 2026-12-15), unless discounted (e.g. Corry),
// billed to whoever ordered it, paid at closing. Pre-listing is always ordered by the seller.
import type { Answers } from './inspection';
import { ALL_POINTS, MOISTURE_KEYS, WOOD_MOISTURE_PCT } from './inspection';
import type { BookItem } from './priceBook';
import { lineTotal } from './pricing';

export type WdiKind = 'prelisting' | 'buyer';
export const WDI_KIND_LABEL: Record<WdiKind, string> = { prelisting: 'Pre-listing inspection', buyer: 'Buyer side inspection' };
export const WDI_FEE = 110;
/** Standard fee by kind (Nathan 2026-12-15: pre-listing is $55). */
export const WDI_FEES: Record<WdiKind, number> = { prelisting: 55, buyer: WDI_FEE };
export const wdiFee = (k: WdiKind | '') => (k ? WDI_FEES[k] : WDI_FEE);

export const AREAS = [
  ['basement', 'Basement'], ['crawlspace', 'Crawlspace'], ['main', 'Main Level'], ['attic', 'Attic'], ['garage', 'Garage'],
  ['exterior', 'Exterior'], ['porch', 'Porch'], ['addition', 'Addition'], ['other', 'Other'],
] as const;
export type AreaKey = (typeof AREAS)[number][0];

/** NPMA-33 Section IV optional key. */
export const OBSTRUCTIONS = [
  'Fixed ceiling', 'Suspended ceiling', 'Fixed wall covering', 'Floor covering', 'Insulation', 'Cabinets or shelving',
  'Stored items', 'Furnishings', 'Appliances', 'No access or entry', 'Limited access', 'No access beneath',
  'Only visual access', 'Cluttered condition', 'Standing water', 'Dense vegetation', 'Exterior siding', 'Window well covers',
  'Wood pile', 'Snow', 'Unsafe conditions', 'Rigid foam board', 'Synthetic stucco', 'Duct work, wiring, and/or plumbing',
  'Spray foam insulation', 'Equipment',
];

/** Obstructions to potential repairs (Nathan 2026-12-15): we see the problem but can't fix it until this is remedied. */
export const REPAIR_BLOCKS = [
  'Low clearance', 'No access', 'Plumbing through or next to joists', 'Electrical wiring', 'HVAC ductwork or equipment',
  'Standing water', 'Safety hazard (for example asbestos)', 'Other',
];
/** Picks that mean the office's wiring, plumbing or ductwork notice goes in the email. */
const RELOCATE = /plumbing|electrical|hvac/i;
export const blocksRelocation = (m: Pick<Moisture, 'repairBlocks'>) => (m.repairBlocks ?? []).some(x => RELOCATE.test(x));
/** One sentence for the forms, report and email; '' when nothing is in the way. */
export function repairBlocksSentence(m: Pick<Moisture, 'repairBlocks' | 'repairBlocksText'>) {
  const picks = (m.repairBlocks ?? []).filter(x => x !== 'Other').map(x => x.replace(/ \(for example asbestos\)/, '').toLowerCase());
  const extra = (m.repairBlocksText ?? '').trim();
  if (!picks.length && !extra) return '';
  return `Obstructions to repairs (must be remedied before repairs can be made): ${[...picks, ...(extra ? [extra] : [])].join('; ')}.`;
}

export type Check = { on: boolean; text: string };
export type Area = { on: boolean; codes: number[]; text: string };
export type Npma = {
  structures: string;
  visible: boolean | null;                  // false = A (no visible evidence), true = B
  live: Check; evidence: Check; damage: Check;
  noAction: Check; recommend: Check;
  areas: Record<AreaKey, Area>;
  comments: string; attachments: string;
};
export type YesNo = boolean | null;
export type Moisture = {
  fungi: YesNo; excessive: YesNo; damaged: YesNo;
  correction: '' | 'this' | 'another' | 'not';
  obstructed: YesNo;
  /** Wiring, plumbing or ductwork in the way of repairs: adds the obstruction notice to the office email (Nathan 2026-12-11).
   *  Set from repairBlocks when one of those is picked. */
  blocksRepairs?: boolean;
  /** Obstructions to potential repairs, both WDI kinds (Nathan 2026-12-15): we see it but can't fix it until it's remedied. */
  repairBlocks?: string[]; repairBlocksText?: string;
  readingLow: string; readingHigh: string;   // wood moisture %, printed in the comments
  comments: string;
};
export type Bucket = 'must' | 'borderline' | 'home' | 'none';
export type Listing = { must: string; borderline: string; hvac: string; plumbing: string; construction: string; other: string; moves: Record<string, Bucket>;
  /** Price shown on the report, by priced-line key (Nathan 2026-12-11). Only home-inspector items use it now:
   *  must-fix always shows prices and borderline never does (Nathan 2026-12-15). */
  showPrice?: Record<string, boolean>;
  /** Must-fix item id -> the priced line that fixes it; '' = the inspector chose to explain instead (Nathan 2026-12-15). */
  cover?: Record<string, string>;
  /** Must-fix item id -> why there is no price. Printed on the report next to the item. */
  why?: Record<string, string>;
  /** Must-fix item id -> leave it off the report (only items that are not on the NPMA-33 or Moisture form). */
  drop?: Record<string, boolean>;
  /** NPMA-33 lists termites but no termite treatment is priced: why (for example proof of an earlier treatment). */
  termiteWhy?: string };
export type WdiSend =
  | { status: 'sending' }
  | { status: 'sent'; number: number; at: string; emailedTo: string[]; note?: string; frDocs: number }
  | { status: 'error'; note: string };
export type Wdi = {
  on: boolean; kind: WdiKind | '';
  orderedBy: 'buyer' | 'seller' | '';
  agent: { name: string; email: string; phone: string };
  fee: string; feeNote: string;
  /** Buyer side: the property is a condo, so the clear email leaves out the buyer's warranty (Nathan 2026-12-11). */
  condo?: boolean;
  license: string;                          // inspector's license, filled from the settings by name
  npma: Npma; moisture: Moisture; listing: Listing;
  emailAgent: boolean; emailCustomer: boolean;
  sig: string | null; clientRef?: string; send?: WdiSend;
  /** CompanyCam photo report (Nathan 2026-12-15): a job link to use instead of the address match, and all of its photos
   *  instead of only today's. */
  companycam?: { project: string; all: boolean };
  /** Pre-listing: the inspector went back to the drawing before sending (Nathan 2026-12-15). */
  graphChecked?: boolean;
  /** Set when the office is correcting a saved WDI: the report keeps its number, inspector, date and signature. */
  revise?: WdiRevise;
};
export type WdiRevise = { id: string; number: number; inspector: string; license: string; inspectedOn: string; revision: number; reason: string };

const check = (): Check => ({ on: false, text: '' });
export const emptyNpma = (): Npma => ({
  structures: 'House', visible: null, live: check(), evidence: check(), damage: check(), noAction: check(), recommend: check(),
  areas: Object.fromEntries(AREAS.map(([k]) => [k, { on: false, codes: [] as number[], text: "" } as Area])) as unknown as Record<AreaKey, Area>,
  comments: 'All fees to be paid to Talent Pest Control.', attachments: '',
});
export const emptyMoisture = (): Moisture => ({
  fungi: null, excessive: null, damaged: null, correction: '', obstructed: null, readingLow: '', readingHigh: '', comments: '',
});
export const emptyWdi = (): Wdi => ({
  on: false, kind: '', orderedBy: '', agent: { name: '', email: '', phone: '' }, fee: String(WDI_FEE), feeNote: '', license: '',
  npma: emptyNpma(), moisture: emptyMoisture(),
  listing: { must: '', borderline: '', hvac: '', plumbing: '', construction: '', other: '', moves: {} },
  emailAgent: true, emailCustomer: false, sig: null,
});

export const fee = (w: Wdi) => { const n = Number(w.fee); return Number.isFinite(n) && n >= 0 ? n : wdiFee(w.kind); };
/** Who ordered it: pre-listing is always the seller (Nathan 2026-12-15). */
export const orderedBy = (w: Pick<Wdi, 'kind' | 'orderedBy'>) => (w.kind === 'prelisting' ? 'seller' : w.orderedBy);
export const agentLabel = (k: WdiKind | '') => (k === 'buyer' ? "Buyer's agent" : 'Listing agent');

/** The steps for a WDI inspection, in order. */
export const wdiSteps = (k: WdiKind | '') => (k === 'prelisting'
  ? ['Customer', 'Drawing', 'Inspection', 'NPMA-33', 'Moisture', 'Work', 'Report'] as const
  : ['Customer', 'Drawing', 'NPMA-33', 'Moisture', 'Report'] as const); // buyer side gets the drawing too (Nathan 2026-12-15)

/** Highest and lowest of the 27-point moisture readings, as strings for the moisture form. */
export function readingsFromAnswers(a: Answers) {
  const vals = MOISTURE_KEYS.map(k => a[k]?.value).filter(v => v != null && v !== '' && v !== 'N/A').map(Number).filter(Number.isFinite);
  return vals.length ? { low: String(Math.min(...vals)), high: String(Math.max(...vals)) } : null;
}

/** Comments line for the moisture form, from the readings. */
export const readingsText = (m: Moisture) => {
  const lo = m.readingLow.trim(), hi = m.readingHigh.trim();
  if (!lo && !hi) return '';
  return lo && hi && lo !== hi ? `Moisture readings range from ${lo}% to ${hi}%.` : `Moisture reading ${hi || lo}%.`;
};

/** What is missing before the forms can be sent, in plain words. */
export function wdiProblems(w: Wdi, c: { last_name: string; address: string }) {
  const out: string[] = [];
  if (!w.kind) out.push('Pick pre-listing or buyer side on the Customer step.');
  if (!c.last_name.trim() || !c.address.trim()) out.push('Enter the customer name and property address.');
  if (!orderedBy(w)) out.push('Say who ordered the inspection (buyer or seller).');
  if (w.fee.trim() === '' || !(Number(w.fee) >= 0)) out.push('Enter the inspection fee.');
  else if (Number(w.fee) !== wdiFee(w.kind) && !w.feeNote.trim()) out.push(`Say why the fee is not $${wdiFee(w.kind)} (for example Corry discount).`);
  if (!w.license.trim()) out.push('Enter your inspector license number.');
  const n = w.npma;
  if (n.visible === null) out.push('NPMA-33 Section II: check A (no visible evidence) or B (visible evidence).');
  if (n.visible) {
    if (!n.live.on && !n.evidence.on && !n.damage.on) out.push('NPMA-33 Section II: check what was seen under B (1, 2 or 3).');
    for (const [k, label] of [['live', 'live insects'], ['evidence', 'dead insects or evidence'], ['damage', 'visible damage']] as const)
      if (n[k].on && !n[k].text.trim()) out.push(`NPMA-33 Section II: describe the ${label} and where.`);
  }
  if (!n.noAction.on && !n.recommend.on) out.push('NPMA-33 Section III: check "No action" or "Recommended action".');
  if (n.noAction.on && n.recommend.on) out.push('NPMA-33 Section III: check only one recommendation box.');
  if (n.visible && n.noAction.on && !n.noAction.text.trim()) out.push('NPMA-33 Section III: explain why no action is recommended when box B is checked.');
  if (n.recommend.on && !n.recommend.text.trim()) out.push('NPMA-33 Section III: say what treatment is recommended.');
  if (!n.structures.trim()) out.push('NPMA-33: enter the structure(s) inspected.');
  const m = w.moisture;
  if (m.fungi === null || m.excessive === null || m.damaged === null) out.push('Moisture form: answer the three yes/no questions.');
  if (m.excessive && !m.comments.trim()) out.push('Moisture form: describe the excessive moisture under comments.');
  if (m.damaged && !m.correction) out.push('Moisture form: say who will correct the damage.');
  if (m.obstructed === null) out.push('Moisture form: say whether any areas were obstructed.');
  if (m.obstructed && !m.comments.trim()) out.push('Moisture form: describe the obstructed areas under comments.');
  if (m.repairBlocks?.includes('Other') && !(m.repairBlocksText ?? '').trim()) out.push('Moisture form: describe the "Other" obstruction to repairs.');
  for (const v of [m.readingLow, m.readingHigh]) if (v.trim() && !(Number(v) >= 0 && Number(v) <= 100)) out.push('Moisture readings must be numbers (percent).');
  if (w.emailAgent && w.agent.email.trim() && !/^\S+@\S+\.\S+$/.test(w.agent.email.trim())) out.push("The agent's email doesn't look right.");
  if (w.revise) { if (!w.revise.reason.trim()) out.push('Say what was corrected.'); }
  else if (!w.sig) out.push('Sign as the inspector.');
  return out;
}

// ---------- Pre-listing report ----------
export const BORDERLINE_FROM_PCT = 16; // DRAFT: readings from here up to the WOOD_MOISTURE_PCT cutoff are "borderline"

export const REPORT_TEXT = {
  title: 'Pre-Listing Inspection Report',
  intro: 'We inspected this home before it goes on the market so you have as much advance notice as possible. ' +
    'This report lists what will need to be fixed to pass a wood destroying insect (WDI) inspection, borderline items that may come up ' +
    'depending on conditions at the time of the buyer\'s inspection, and other things our inspector noticed that a home inspector may flag. ' +
    'The official NPMA-33 WDI report and Moisture report are attached.',
  must: 'Must fix for the WDI',
  mustNote: 'These items would be called out on a WDI or moisture report today and will need to be corrected before closing.',
  borderline: 'Borderline items',
  borderlineNote: 'These may or may not be required, depending on conditions in the crawl space at the time of the buyer\'s inspection. ' +
    'Some buyers or inspectors may ask for a dehumidifier even when our inspector does not call for one. ' +
    'Moisture under a home is driven by humid outside air, HVAC ductwork that sweats, moisture from the ground, and a vapor barrier that is missing or not installed correctly.',
  /** Printed as a boxed, bold callout so the agent can't miss it (Nathan 2026-12-15). */
  borderlineAlert: 'Borderline conditions can change a great deal between inspections, especially after heavy rain or a change of season.',
  /** Borderline work is named without prices so it becomes a conversation (Nathan 2026-12-15). */
  borderlineFixes: 'Possible fixes to talk through (no prices: call us and we will go over the options)',
  home: 'Items a home inspector may flag',
  homeNote: 'Our inspector noticed these while on site. We are not checking for them and this is not a complete list.',
  disclaimer: 'Talent Pest Control is a licensed pest control company. We are not home inspectors, structural engineers, HVAC technicians, ' +
    'electricians, or plumbers, and this report is not a home inspection, a structural report, or a guarantee. It is a courtesy based on a ' +
    'visual inspection of readily accessible areas on the date shown. Have a qualified professional evaluate any item before relying on it.',
  prices: 'Prices are good for 30 days and are confirmed on a signed proposal. Work is scheduled after the proposal is signed.',
};

const yes = (a: Answers, k: string) => a[k]?.value === 'Yes';
const no = (a: Answers, k: string) => a[k]?.value === 'No';
const withNote = (text: string, a: Answers, k: string) => (a[k]?.note?.trim() ? `${text}: ${a[k]!.note!.trim()}` : text);
const lines = (s: string) => s.split('\n').map(x => x.trim()).filter(Boolean);

// ---------- Must fix: every item needs a price or an explanation (Nathan 2026-12-15) ----------
const TERMITE_WORDS = /termite|subterranean|formosan|drywood|dampwood/i;
const TERMITE_TREATMENT = /termidor|termite treat|soil pre|sentricon/i;
const BEETLE_TREATMENT = /beetle/i;
const WOOD_REPAIR = /joist|sill|band board|beam|girder|subfloor/i;
export const isTermiteTreatment = (name: string) => TERMITE_TREATMENT.test(name) && !/warranty|mulch/i.test(name);

export type MustFinding = {
  id: string; text: string;
  /** On the NPMA-33 or Moisture form, which go with the report, so it can't be left off: only explained. */
  official: boolean;
  /** Termites on the NPMA-33: needs a termite treatment, or the termite explanation. */
  termite: boolean;
  /** Priced work that fixes it without the inspector picking. */
  fixes: ((name: string) => boolean) | null;
};

/** Crawl space findings that are borderline unless the inspector put work that fixes them under Must fix: then they
 *  move to Must fix with that work, so nothing is listed in both sections (Nathan 2026-12-15). */
export function borderFindings(w: Wdi, a: Answers): { id: string; text: string; fixes: (name: string) => boolean }[] {
  const m = w.moisture, out: { id: string; text: string; fixes: (name: string) => boolean }[] = [];
  const dry = (x: string) => /vapor barrier|encapsulation|dehumid/i.test(x);
  const hi = Number(m.readingHigh);
  if (m.readingHigh.trim() && Number.isFinite(hi) && !m.excessive) {
    if (hi >= WOOD_MOISTURE_PCT) out.push({ id: 'b_readings', text: `Wood moisture readings up to ${hi}%`, fixes: dry });
    else if (hi >= BORDERLINE_FROM_PCT) out.push({ id: 'b_readings', text: `Wood moisture readings up to ${hi}%, close to the ${WOOD_MOISTURE_PCT}% level`, fixes: dry });
  }
  if (a.crawl_vapor_barrier?.value === 'Needs Attention') out.push({ id: 'b_vapor', text: withNote('Vapor barrier needs attention', a, 'crawl_vapor_barrier'), fixes: x => /vapor barrier|encapsulation/i.test(x) });
  if (no(a, 'crawl_ventilation')) out.push({ id: 'b_vent', text: withNote('Crawl space ventilation is poor', a, 'crawl_ventilation'), fixes: x => /vent|dehumid|encapsulation/i.test(x) });
  if (yes(a, 'crawl_musty')) out.push({ id: 'b_musty', text: withNote('Musty smell in the crawl space', a, 'crawl_musty'), fixes: dry });
  if (yes(a, 'crawl_fungus') && !m.fungi) out.push({ id: 'b_fungus', text: withNote('Some fungus in the crawl space', a, 'crawl_fungus'), fixes: x => /fungus|encapsulation/i.test(x) });
  return out;
}

/** The must-fix items, each with an id that stays put while the forms don't change. mustNames = names of the priced
 *  work under Must fix, which pulls the borderline findings it fixes into Must fix. */
export function mustFindings(w: Wdi, a: Answers, mustNames: string[] = []): MustFinding[] {
  const n = w.npma, m = w.moisture, L = w.listing;
  const out: MustFinding[] = [];
  const insect = (id: string, text: string, wood: boolean) => {
    const termite = TERMITE_WORDS.test(text);
    const fixes = termite ? isTermiteTreatment
      : /beetle|powder ?post|anobiid|lyctid/i.test(text) ? (x: string) => BEETLE_TREATMENT.test(x) || (wood && WOOD_REPAIR.test(x))
      : wood ? (x: string) => WOOD_REPAIR.test(x) : null;
    out.push({ id, text, official: true, termite, fixes });
  };
  if (n.visible) {
    if (n.live.on) insect('live', `Live wood destroying insects: ${n.live.text.trim()}`, false);
    if (n.evidence.on) insect('evidence', `Evidence of wood destroying insects: ${n.evidence.text.trim()}`, false);
    if (n.damage.on) insect('damage', `Visible damage from wood destroying insects: ${n.damage.text.trim()}`, true);
  }
  if (n.recommend.on && n.recommend.text.trim()) insect('recommend', `Recommended treatment: ${n.recommend.text.trim()}`, false);
  // Termites written only in an area box still count as termites listed on the NPMA-33.
  if (!out.some(f => f.termite) && Object.values(n.areas).some(x => x.on && TERMITE_WORDS.test(x.text)))
    out.push({ id: 'areas_termites', text: 'Termites noted on the NPMA-33', official: true, termite: true, fixes: isTermiteTreatment });
  if (m.fungi) out.push({ id: 'fungi', text: 'Wood destroying fungi below the first floor', official: true, termite: false, fixes: x => /fungus|dsv|encapsulation/i.test(x) });
  if (m.excessive) out.push({ id: 'excessive', text: 'Excessive moisture below the first floor', official: true, termite: false, fixes: x => /dehumid|vapor barrier|encapsulation|sump|french drain/i.test(x) });
  if (m.damaged) out.push({ id: 'fungi_damage', text: 'Wood members damaged by fungi below the first floor', official: true, termite: false, fixes: x => WOOD_REPAIR.test(x) });
  if (yes(a, 'crawl_standing_water')) out.push({ id: 'standing_water', text: withNote('Standing water in the crawl space', a, 'crawl_standing_water'), official: false, termite: false, fixes: x => /sump|french drain|encapsulation/i.test(x) });
  if (yes(a, 'crawl_damaged_wood')) out.push({ id: 'damaged_wood', text: withNote('Damaged wood members in the crawl space', a, 'crawl_damaged_wood'), official: false, termite: false, fixes: x => WOOD_REPAIR.test(x) });
  for (const b of borderFindings(w, a)) if (mustNames.some(b.fixes)) out.push({ id: b.id, text: b.text, official: false, termite: false, fixes: b.fixes });
  for (const t of lines(L.must)) out.push({ id: `typed:${t}`, text: t, official: false, termite: false, fixes: null });
  return out;
}

export type MustRow = { f: MustFinding; by: PricedLine[]; why: string; dropped: boolean; ok: boolean };
/** Checks that what's under Must fix matches "Our price to correct" (Nathan 2026-12-15): each item has priced work
 *  or a written reason, termites on the NPMA-33 have a termite treatment or a reason, and no must-fix price is left
 *  without an item. */
export function mustCheck(w: Wdi, a: Answers, priced: PricedLine[]) {
  const L = w.listing;
  const mustLines = bucketLines(priced, L.moves).must;
  const findings = mustFindings(w, a, mustLines.map(l => l.item.name));
  const termiteLines = mustLines.filter(l => isTermiteTreatment(l.item.name));
  const termiteFound = findings.some(f => f.termite);
  const termiteWhy = (L.termiteWhy ?? '').trim();
  const rows: MustRow[] = findings.map(f => {
    const pick = L.cover?.[f.id];
    const picked = pick ? mustLines.filter(l => l.key === pick) : [];
    const by = pick === '' ? [] : picked.length ? picked : f.fixes ? mustLines.filter(l => f.fixes!(l.item.name)) : [];
    const why = (L.why?.[f.id] ?? '').trim();
    const dropped = !f.official && !!L.drop?.[f.id];
    const ok = f.termite ? (termiteLines.length > 0 && pick !== '') || !!termiteWhy || !!why : by.length > 0 || !!why;
    return { f, by, why, dropped, ok };
  });
  const used = new Set(rows.flatMap(r => r.by.map(l => l.key)));
  // Priced must-fix work that no item calls for is fine (Nathan 2026-12-15: "don't require this"); it still prints.
  const orphans = mustLines.filter(l => !used.has(l.key));
  const problems: string[] = [];
  const short = (t: string) => (t.length > 60 ? `${t.slice(0, 57)}...` : t);
  if (termiteFound && !termiteLines.length && !termiteWhy)
    problems.push('The NPMA-33 lists termites: add a termite treatment on the Work step, or explain why none is needed (for example, proof of an earlier treatment).');
  for (const r of rows) if (!r.ok && !(r.f.termite && !termiteLines.length))
    problems.push(`Must fix "${short(r.f.text)}" has no price: pick the work that fixes it, or explain why there is no price.`);
  return { rows, orphans, termiteFound, termiteTreated: termiteLines.length > 0, termiteWhy, problems };
}

/** Findings for each section of the pre-listing report, from the forms, the 27-point, and the inspector's notes.
 *  mustNames: priced work under Must fix (its borderline findings move to Must fix). */
export function listingFindings(w: Wdi, a: Answers, mustNames: string[] = []) {
  const L = w.listing;
  const must = mustFindings(w, a, mustNames).map(f => f.text), home: string[] = [];
  const borderline = borderFindings(w, a).filter(b => !mustNames.some(b.fixes)).map(b => b.text);
  borderline.push(...lines(L.borderline));

  const rodent = ['crawl_rodents', 'attic_rodents', 'int_rodents', 'int_droppings'].filter(k => yes(a, k));
  if (rodent.length) home.push(`Signs of rodents (${rodent.map(k => ALL_POINTS.find(p => p.key === k)?.label.replace('Evidence of ', '').toLowerCase() ?? k).join(', ')})` +
    (rodent.map(k => a[k]?.note?.trim()).filter(Boolean).length ? `: ${rodent.map(k => a[k]?.note?.trim()).filter(Boolean).join('; ')}` : ''));
  if (yes(a, 'int_pests')) home.push(withNote('Signs of pests inside the home', a, 'int_pests'));
  for (const [k, t] of [['crawl_entry_points', 'Pest entry points around the crawl space'], ['int_entry_points', 'Pest entry points inside the home']] as const)
    if (yes(a, k)) home.push(withNote(t, a, k));
  if (a.attic_entry_points?.value === 'Needs Attention') home.push(withNote('Attic entry points need attention', a, 'attic_entry_points'));
  if (yes(a, 'crawl_foundation_cracks')) home.push(withNote('Cracks in the foundation', a, 'crawl_foundation_cracks'));
  if (yes(a, 'ext_brick_cracks')) home.push(withNote('Cracks in the brick', a, 'ext_brick_cracks'));
  if (no(a, 'ext_gutters_clear')) home.push(withNote('Gutters are full of debris', a, 'ext_gutters_clear'));
  if (yes(a, 'ext_trees_over_roof')) home.push(withNote('Trees hang over the roof', a, 'ext_trees_over_roof'));
  if (no(a, 'ext_window_screens')) home.push(withNote('Window screens missing', a, 'ext_window_screens'));
  if (no(a, 'attic_ventilation')) home.push(withNote('Attic ventilation is poor', a, 'attic_ventilation'));
  for (const [k, t] of [['hvac', 'Possible HVAC issue'], ['plumbing', 'Possible plumbing issue'], ['construction', 'Unusual construction or repair']] as const)
    for (const x of lines(L[k])) home.push(`${t}: ${x}`);
  home.push(...lines(L.other));
  return { must, borderline, home };
}

/** Which report section a priced line belongs in, unless the inspector moved it. Everything the inspector adds on
 *  the Work step is Must fix (Nathan 2026-12-15: a staked vapor barrier had gone to Borderline). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function defaultBucket(_item?: Pick<BookItem, 'section' | 'name'>): Bucket {
  return 'must';
}
export const BUCKET_LABEL: Record<Bucket, string> = { must: 'Must fix', borderline: 'Borderline', home: 'Home inspector', none: 'Leave off report' };

export type PricedLine = { key: string; item: BookItem; qty: number; scope: string; price: number; recurring: string };
export function bucketLines(priced: PricedLine[], moves: Record<string, Bucket>) {
  const out: Record<Exclude<Bucket, 'none'>, PricedLine[]> = { must: [], borderline: [], home: [] };
  for (const l of priced) { const b = moves[l.key] ?? defaultBucket(l.item); if (b !== 'none') out[b].push(l); }
  return out;
}
/** Does the report show this line's price? Must-fix always shows (it has to match the must-fix items) and borderline
 *  never does, so it becomes a conversation (Nathan 2026-12-15). Home-inspector items only when ticked (2026-12-11). */
export const priceShown = (key: string, bucket: Exclude<Bucket, 'none'>, show: Record<string, boolean> | undefined) =>
  bucket === 'must' ? true : bucket === 'borderline' ? false : !!show?.[key];

/** Line name with its count, e.g. "Floor Joist 2x8x8 (2)": every woodwork line shows how many (Nathan 2026-12-15). */
export const lineLabel = (l: Pick<PricedLine, 'item' | 'qty'>) =>
  l.item.unit === 'each' && (l.qty !== 1 || WOOD_REPAIR.test(l.item.name)) ? `${l.item.name} (${l.qty})` : l.item.name;

export const linePrice = (item: BookItem, qty: number) => (item.recurring_price != null ? (item.initial_price ?? 0) : lineTotal({ item, qty }));
