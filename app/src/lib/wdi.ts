// WDI inspections (Nathan 2026-12-03). The inspector fills in the NPMA-33 and the Moisture form here and signs once;
// the server makes the PDFs, uploads them to FieldRoutes and emails them. Pre-listing also gets the 27-point and a
// report for the listing agent: must fix for the WDI, borderline, and things a home inspector may flag, with prices.
// Always Talent Pest Control. Fee $110 unless discounted (e.g. Corry), billed to whoever ordered it, paid at closing.
import type { Answers } from './inspection';
import { ALL_POINTS, MOISTURE_KEYS, WOOD_MOISTURE_PCT } from './inspection';
import type { BookItem } from './priceBook';
import { lineTotal } from './pricing';

export type WdiKind = 'prelisting' | 'buyer';
export const WDI_KIND_LABEL: Record<WdiKind, string> = { prelisting: 'Pre-listing inspection', buyer: 'Buyer side inspection' };
export const WDI_FEE = 110;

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
  /** Wiring, plumbing or ductwork in the way of repairs: adds the obstruction notice to the office email (Nathan 2026-12-11). */
  blocksRepairs?: boolean;
  readingLow: string; readingHigh: string;   // wood moisture %, printed in the comments
  comments: string;
};
export type Bucket = 'must' | 'borderline' | 'home' | 'none';
export type Listing = { must: string; borderline: string; hvac: string; plumbing: string; construction: string; other: string; moves: Record<string, Bucket>;
  /** Price shown on the report, by priced-line key (Nathan 2026-12-11). Unset: shown for must-fix, hidden for the optional sections. */
  showPrice?: Record<string, boolean> };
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

export const fee = (w: Wdi) => { const n = Number(w.fee); return Number.isFinite(n) && n >= 0 ? n : WDI_FEE; };
export const agentLabel = (k: WdiKind | '') => (k === 'buyer' ? "Buyer's agent" : 'Listing agent');

/** The steps for a WDI inspection, in order. */
export const wdiSteps = (k: WdiKind | '') => (k === 'prelisting'
  ? ['Customer', 'Drawing', 'Inspection', 'NPMA-33', 'Moisture', 'Work', 'Report'] as const
  : ['Customer', 'NPMA-33', 'Moisture', 'Report'] as const);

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
  if (!w.orderedBy) out.push('Say who ordered the inspection (buyer or seller).');
  if (w.fee.trim() === '' || !(Number(w.fee) >= 0)) out.push('Enter the inspection fee.');
  else if (Number(w.fee) !== WDI_FEE && !w.feeNote.trim()) out.push('Say why the fee is not $110 (for example Corry discount).');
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
    'Moisture under a home is driven by humid outside air, HVAC ductwork that sweats, moisture from the ground, and a vapor barrier that is missing or not installed correctly. ' +
    'Borderline conditions can change a great deal between inspections, especially after heavy rain or a change of season.',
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

/** Findings for each section of the pre-listing report, from the forms, the 27-point, and the inspector's notes. */
export function listingFindings(w: Wdi, a: Answers) {
  const n = w.npma, m = w.moisture, L = w.listing;
  const must: string[] = [], borderline: string[] = [], home: string[] = [];

  if (n.visible) {
    if (n.live.on) must.push(`Live wood destroying insects: ${n.live.text.trim()}`);
    if (n.evidence.on) must.push(`Evidence of wood destroying insects: ${n.evidence.text.trim()}`);
    if (n.damage.on) must.push(`Visible damage from wood destroying insects: ${n.damage.text.trim()}`);
  }
  if (n.recommend.on && n.recommend.text.trim()) must.push(`Recommended treatment: ${n.recommend.text.trim()}`);
  if (m.fungi) must.push('Wood destroying fungi below the first floor');
  if (m.excessive) must.push('Excessive moisture below the first floor');
  if (m.damaged) must.push('Wood members damaged by fungi below the first floor');
  if (yes(a, 'crawl_standing_water')) must.push(withNote('Standing water in the crawl space', a, 'crawl_standing_water'));
  if (yes(a, 'crawl_damaged_wood')) must.push(withNote('Damaged wood members in the crawl space', a, 'crawl_damaged_wood'));
  must.push(...lines(L.must));

  const hi = Number(m.readingHigh);
  if (m.readingHigh.trim() && Number.isFinite(hi) && !m.excessive) {
    if (hi >= WOOD_MOISTURE_PCT) borderline.push(`Wood moisture readings up to ${hi}%`);
    else if (hi >= BORDERLINE_FROM_PCT) borderline.push(`Wood moisture readings up to ${hi}%, close to the ${WOOD_MOISTURE_PCT}% level`);
  }
  if (a.crawl_vapor_barrier?.value === 'Needs Attention') borderline.push(withNote('Vapor barrier needs attention', a, 'crawl_vapor_barrier'));
  if (no(a, 'crawl_ventilation')) borderline.push(withNote('Crawl space ventilation is poor', a, 'crawl_ventilation'));
  if (yes(a, 'crawl_musty')) borderline.push(withNote('Musty smell in the crawl space', a, 'crawl_musty'));
  if (yes(a, 'crawl_fungus') && !m.fungi) borderline.push(withNote('Some fungus in the crawl space', a, 'crawl_fungus'));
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

/** Which report section a priced line belongs in, unless the inspector moved it. */
export function defaultBucket(item: Pick<BookItem, 'section' | 'name'>): Bucket {
  if (/termi|fungus|beetle|sentricon|soil pre/i.test(item.name)) return 'must';
  if (item.section === 'foundation') return 'must';
  if (item.section === 'moisture') return /screen crawl vents|drip edge|siding shield/i.test(item.name) ? 'home' : 'borderline';
  return 'home';
}
export const BUCKET_LABEL: Record<Bucket, string> = { must: 'Must fix', borderline: 'Borderline', home: 'Home inspector', none: 'Leave off report' };

export type PricedLine = { key: string; item: BookItem; qty: number; scope: string; price: number; recurring: string };
export function bucketLines(priced: PricedLine[], moves: Record<string, Bucket>) {
  const out: Record<Exclude<Bucket, 'none'>, PricedLine[]> = { must: [], borderline: [], home: [] };
  for (const l of priced) { const b = moves[l.key] ?? defaultBucket(l.item); if (b !== 'none') out[b].push(l); }
  return out;
}
/** Does the report show this line's price? Must-fix prices show unless unticked; borderline and home-inspector
 *  items (often work we'd want a closer look at first) show only when the inspector ticks them (Nathan 2026-12-11). */
export const priceShown = (key: string, bucket: Exclude<Bucket, 'none'>, show: Record<string, boolean> | undefined) => show?.[key] ?? bucket === 'must';

export const linePrice = (item: BookItem, qty: number) => (item.recurring_price != null ? (item.initial_price ?? 0) : lineTotal({ item, qty }));
