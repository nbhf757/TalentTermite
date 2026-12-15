// PDF layouts for the NPMA-33 WDI report (Nathan cleared reproducing it, 2026-12-03), the Moisture Inspection Report,
// and the pre-listing report. Laid out to match the forms Talent fills in through FieldRoutes today.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'npm:pdf-lib@1.17.1';
import { cleanBlockPhotos, cleanSeen } from './extras.ts';
import { cleanPlan, drawPlan, legendLines } from './plan.ts';

export const COMPANY = {
  name: 'Talent Pest Control', street: '515 Central Dr Ste 101', city: 'Virginia Beach, VA 23454', phone: '(757) 530-4060',
  license: '14899', email: 'office@talenttermite.com',
};

export const clean = (s: string) => String(s ?? '')
  .replace(/[\u2212\u2010\u2011]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
  .replace(/\u2026/g, '...').replace(/\u2265/g, '>=').replace(/\u2264/g, '<=')
  .replace(/[^\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2022\u20AC\u2122]/g, '');

export function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of clean(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const t = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(t, size) <= width || !line) line = t;
      else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

export type Check = { on: boolean; text: string };
export type Npma = {
  structures: string; visible: boolean | null; live: Check; evidence: Check; damage: Check; noAction: Check; recommend: Check;
  areas: Record<string, { on: boolean; codes: number[]; text: string }>; comments: string; attachments: string;
};
export type Moisture = {
  fungi: boolean | null; excessive: boolean | null; damaged: boolean | null; correction: '' | 'this' | 'another' | 'not';
  obstructed: boolean | null; comments: string;
};
export type FormInfo = {
  date: string;                       // YYYY-MM-DD
  property: [string, string];         // street, city/state/zip
  inspector: string; license: string; fee: number; signature: Uint8Array;
  revised?: string;                   // e.g. "REVISED 12/3/2026" when the office re-issues a corrected report
};

const AREAS: [string, string][] = [
  ['basement', 'Basement'], ['crawlspace', 'Crawlspace'], ['main', 'Main Level'], ['attic', 'Attic'], ['garage', 'Garage'],
  ['exterior', 'Exterior'], ['porch', 'Porch'], ['addition', 'Addition'], ['other', 'Other'],
];
const KEY = [
  'Fixed ceiling', 'Suspended ceiling', 'Fixed wall covering', 'Floor covering', 'Insulation', 'Cabinets or shelving', 'Stored items',
  'Furnishings', 'Appliances', 'No access or entry', 'Limited access', 'No access beneath', 'Only visual access', 'Cluttered condition',
  'Standing water', 'Dense vegetation', 'Exterior siding', 'Window well covers', 'Wood pile', 'Snow', 'Unsafe conditions',
  'Rigid foam board', 'Synthetic stucco', 'Duct work, wiring, and/or plumbing', 'Spray foam insulation', 'Equipment',
];
const NPMA_FOOT = 'Form NPMA-33 (7/01/19) (c) 2019 National Pest Management Association. All Rights Reserved. No reproduction of this form is permitted without the express permission of NPMA.';
const NPMA_FOOT2 = 'Previous editions are obsolete after 12/31/19. This form is approved for FHA and VA loans.';

const CONSUMER_INFO: [string, string][] = [
  ['About the Inspection:', 'A visual inspection was conducted in the readily accessible areas of the structure(s) indicated (see Page 1) including attics and crawlspaces which permitted entry during the inspection. The inspection included probing and/or sounding of unobstructed and accessible areas to determine the presence or absence of visual evidence of wood destroying insects. The WDI inspection firm is not responsible to repair any damage or treat any infestation at the structure(s) inspected, except as may be provided by separate contract. Also, wood destroying insect infestation and/or damage may exist in concealed or inaccessible areas. The inspection firm cannot guarantee that any wood destroying insect infestation and/or damage disclosed by this inspection represents all of the wood destroying insect infestation and/or damage which may exist as of the date of the inspection. For purposes of this inspection, wood destroying insects include: termites, carpenter ants, carpenter bees, and reinfesting wood boring beetles. This inspection does not include mold, mildew or noninsect wood destroying organisms. This report shall be considered invalid for purposes of securing a mortgage and/or settlement of property transfer if not used within ninety (90) days from the date of inspection. This shall not be construed as a 90-day warranty. There is no warranty, express or implied, related to this report unless disclosed as required by state regulations or a written warranty or service agreement is attached.'],
  ['Treatment Recommendation Guidelines Regarding Subterranean Termites:', 'Treatment or corrective action should be recommended if live termites are found. If no evidence of a previous treatment is documented and evidence of infestation is found, even if no live termites are observed, treatment or corrective action by a licensed pest control company should be recommended. Treatment or corrective action may be recommended if evidence of infestation is observed, and a documented treatment occurred previously, unless the structure is under warranty or covered by a service agreement with a licensed pest control company. For other Wood Destroying Insects, please refer to the NPMA suggested guidelines for added guidance on actions and or treatment.'],
  ['Obstructions and Inaccessible Areas:', 'No inspection was made in areas which required the breaking apart or into, dismantling, removal of any object, including but not limited to: moldings, floor coverings, wall coverings, siding, fixed ceilings, insulation, furniture, appliances, and/or personal possessions; nor were areas inspected which were obstructed or inaccessible for physical access on the date of inspection. Your inspector may write out inaccessible areas or use the key in Section IV. Crawl spaces, attics, and/or other areas may be deemed inaccessible if the opening to the area is not large enough to provide physical access for the inspector or if a ladder was required for access. Crawl spaces (or portions thereof) may also be deemed inaccessible if there is less than 24 inches of clearance from the bottom of the floor joists to the surface below. If any area which has been reported as inaccessible is made accessible, the inspection company may be contacted for another inspection. An additional fee may apply.'],
  ['Consumer Maintenance Advisory Regarding Integrated Pest Management for Prevention of Wood Destroying Insects.', 'Any structure can be attacked by wood destroying insects. Homeowners should be aware of and try to eliminate conditions which promote insect infestation in and around their structure(s). Factors which may lead to wood destroying insect infestation include: earth to wood contact, foam insulation at foundation in contact with soil, faulty grade, improper drainage, firewood against structure(s), insufficient ventilation, moisture, wood debris in crawlspace, wood mulch or ground cover in contact with the structure, tree branches touching structure(s), landscape timbers and wood decay. Should these or other conditions exist, corrective measures should be taken in order to reduce the chances of infestation of wood destroying insects and the need for treatment.'],
  ['Neither the inspecting company nor the inspector has had, presently has, or contemplates having any interest in the property inspected.', ''],
];

type Ctx = { pdf: PDFDocument; reg: PDFFont; bold: PDFFont; ital: PDFFont };
const ink = rgb(0, 0, 0), grey = rgb(0.35, 0.35, 0.35);
async function fonts(pdf: PDFDocument): Promise<Ctx> {
  return { pdf, reg: await pdf.embedFont(StandardFonts.Helvetica), bold: await pdf.embedFont(StandardFonts.HelveticaBold), ital: await pdf.embedFont(StandardFonts.HelveticaOblique) };
}
const box = (pg: PDFPage, x: number, top: number, w: number, h: number, t = 1) =>
  pg.drawRectangle({ x, y: top - h, width: w, height: h, borderColor: ink, borderWidth: t });
const txt = (pg: PDFPage, s: string, x: number, y: number, size: number, f: PDFFont, color = ink) =>
  pg.drawText(clean(s), { x, y, size, font: f, color });
/** Wrapped text starting at y (baseline of first line); returns the y after the last line. */
function para(pg: PDFPage, s: string, x: number, y: number, w: number, size: number, f: PDFFont, lead = 1.25, color = ink) {
  for (const l of wrap(s, f, size, w)) { txt(pg, l, x, y, size, f, color); y -= size * lead; }
  return y;
}
const mark = (on: boolean) => (on ? '[X]' : '[  ]');
const red = rgb(0.75, 0.1, 0.1);
/** Red "REVISED <date>" stamp in the top margin of every page. */
function stampRevised(pdf: PDFDocument, f: PDFFont, label?: string) {
  if (!label) return;
  for (const pg of pdf.getPages()) {
    const s = clean(label), size = 9, w = f.widthOfTextAtSize(s, size), { width, height } = pg.getSize();
    pg.drawText(s, { x: width - 36 - w, y: height - 24, size, font: f, color: red });
  }
}

export async function renderNpma(n: Npma, f: FormInfo): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`WDI Inspection Report - ${f.property[0]}`); pdf.setAuthor(COMPANY.name);
  const c = await fonts(pdf);
  const W = 612, H = 792, L = 36, R = W - 36, CW = R - L;
  const pg = pdf.addPage([W, H]);
  let y = H - 36;

  // Title
  box(pg, L, y, CW, 22, 1.5);
  txt(pg, 'Wood Destroying Insect Inspection Report', L + 6, y - 16, 13, c.bold);
  { const nt = 'Notice: Please read important consumer information on page 2.'; txt(pg, nt, R - 6 - c.bold.widthOfTextAtSize(nt, 7), y - 14, 7, c.bold); }
  y -= 22;

  // Section I
  const mid = L + CW * 0.56, hI = 84;
  box(pg, L, y, CW, hI, 1.5);
  pg.drawLine({ start: { x: mid, y }, end: { x: mid, y: y - hI }, thickness: 1, color: ink });
  txt(pg, 'Section I. General Information', L + 6, y - 14, 10.5, c.bold); txt(pg, 'Inspection Company, Address & Phone', L + 180, y - 14, 6, c.reg);
  [COMPANY.name, COMPANY.street, COMPANY.city, COMPANY.phone].forEach((s, i) => txt(pg, s, L + 6, y - 30 - i * 12, 9, c.bold));
  const licW = (R - mid) * 0.6;
  pg.drawLine({ start: { x: mid + licW, y }, end: { x: mid + licW, y: y - 34 }, thickness: 1, color: ink });
  pg.drawLine({ start: { x: mid, y: y - 34 }, end: { x: R, y: y - 34 }, thickness: 1, color: ink });
  txt(pg, "Company's Pest Control Business Lic. No.", mid + 4, y - 9, 6.5, c.reg); txt(pg, COMPANY.license, mid + 4, y - 24, 10, c.bold);
  txt(pg, 'Date of Inspection', mid + licW + 4, y - 9, 6.5, c.reg); txt(pg, f.date, mid + licW + 4, y - 24, 10, c.bold);
  txt(pg, 'Address of Property Inspected', mid + 4, y - 43, 6.5, c.reg);
  txt(pg, f.property[0], mid + 4, y - 57, 10, c.bold); txt(pg, f.property[1], mid + 4, y - 70, 10, c.bold);
  y -= hI;

  // Inspector row
  const hIns = 40, sx = L + CW * 0.72;
  box(pg, L, y, CW, hIns, 1.5);
  pg.drawLine({ start: { x: sx, y }, end: { x: sx, y: y - hIns }, thickness: 1, color: ink });
  txt(pg, "Inspector's Name, Signature & Certification, Registration, or Lic. #", L + 4, y - 9, 6.5, c.reg);
  txt(pg, f.inspector, L + 8, y - 28, 10, c.bold);
  const sig = await pdf.embedPng(f.signature); const sh = 26, sw = Math.min(110, sig.width * (sh / sig.height));
  pg.drawImage(sig, { x: L + 180, y: y - hIns + 4, width: sw, height: sh });
  txt(pg, f.license, L + 310, y - 28, 10, c.bold);
  txt(pg, 'Structure(s) Inspected', sx + 4, y - 9, 6.5, c.reg);
  para(pg, n.structures, sx + 4, y - 22, R - sx - 8, 9, c.bold, 1.15);
  y -= hIns;

  // Section II
  const top2 = y; y -= 13;
  txt(pg, 'Section II. Inspection Findings', L + 6, y, 10.5, c.bold);
  y = para(pg, 'This report is indicative of the condition of the above identified structure(s) on the date of inspection and is not to be construed as a guarantee or warranty against latent, concealed, or future infestations or wood destroying insect damage. Based on a careful visual inspection of the readily accessible areas of the structure(s) inspected:',
    L + 6, y - 10, CW - 12, 7, c.reg, 1.2) - 4;
  txt(pg, `${mark(n.visible === false)} A. No Visible evidence of wood destroying insects was observed.`, L + 6, y, 8, c.reg); y -= 11;
  txt(pg, `${mark(n.visible === true)} B. Visible evidence of wood destroying insects was observed.`, L + 6, y, 8, c.reg); y -= 12;
  const sub = (on: boolean, label: string, text: string) => {
    txt(pg, `${mark(on)} ${label}`, L + 20, y, 8, c.reg); y -= 11;
    y = (on && text.trim() ? para(pg, text, L + 28, y, CW - 40, 8.5, c.bold, 1.2) : y - 10) - 4;
  };
  sub(!!n.visible && n.live.on, '1. Live insects (description & location):', n.live.text);
  sub(!!n.visible && n.evidence.on, '2. Dead insects, insect parts, frass, shelter tubes, exit holes, or staining (description and location):', n.evidence.text);
  sub(!!n.visible && n.damage.on, '3. Visible damage from wood destroying insects was noted as follows (description and location):', n.damage.text);
  y = para(pg, 'NOTE: This is not a structural damage report. If box B above is checked, it should be understood that some degree of damage, including hidden damage, may be present. If any questions arise regarding damage indicated by this report, it is recommended that the buyer or any interested parties contact a qualified structural professional to determine the extent of damage and the need for repairs.',
    L + 6, y, CW - 12, 7, c.bold, 1.2) - 2;
  box(pg, L, top2, CW, top2 - y, 1.5);

  // Section III
  const top3 = y; y -= 13;
  txt(pg, 'Section III. Recommendations', L + 6, y, 10.5, c.bold); y -= 12;
  txt(pg, `${mark(n.noAction.on)} No action and/or treatment recommended: (Explain if Box B in Section II is checked):`, L + 6, y, 8, c.reg); y -= 11;
  y = (n.noAction.on && n.noAction.text.trim() ? para(pg, n.noAction.text, L + 14, y, CW - 24, 8.5, c.bold, 1.2) : y - 4) - 4;
  txt(pg, `${mark(n.recommend.on)} Recommended action(s) and/or treatment(s) for the control of:`, L + 6, y, 8, c.reg); y -= 11;
  y = (n.recommend.on && n.recommend.text.trim() ? para(pg, n.recommend.text, L + 14, y, CW - 24, 8.5, c.bold, 1.2) : y - 4) - 4;
  box(pg, L, top3, CW, top3 - y, 1.5);

  // Section IV
  const top4 = y, kx = L + CW * 0.64; y -= 13;
  txt(pg, 'Section IV. Obstructions and Inaccessible Areas', L + 6, y, 10.5, c.bold); y -= 9;
  txt(pg, 'The following areas of the structure(s) inspected were obstructed or inaccessible:', L + 6, y, 7, c.reg); y -= 13;
  for (const [k, label] of AREAS) {
    const a = n.areas?.[k] ?? { on: false, codes: [], text: '' };
    const val = [a.codes?.length ? [...a.codes].sort((p, q) => p - q).join(',') : '', a.text?.trim()].filter(Boolean).join(' ');
    txt(pg, `${mark(a.on)} ${label}`, L + 6, y, 8, c.reg);
    const lx = L + 74; pg.drawLine({ start: { x: lx, y: y - 2 }, end: { x: kx - 10, y: y - 2 }, thickness: 0.6, color: ink });
    if (a.on && val) txt(pg, wrap(val, c.bold, 8, kx - lx - 14)[0], lx + 2, y, 8, c.bold);
    y -= 14;
  }
  // key
  let ky = top4 - 11;
  txt(pg, 'The inspector may write out obstructions or use', kx + 4, ky, 7, c.bold); ky -= 8;
  txt(pg, 'the following optional key:', kx + 4, ky, 7, c.bold); ky -= 9;
  const colY = [ky, ky];
  KEY.forEach((k, i) => {
    const col = i < 14 ? 0 : 1;
    for (const l of wrap(`${i + 1}. ${k}`, c.reg, 6, (R - kx) / 2 - 6)) { txt(pg, l, kx + 4 + col * ((R - kx) / 2), colY[col], 6, c.reg); colY[col] -= 7; }
    colY[col] -= 1.2;
  });
  pg.drawLine({ start: { x: kx, y: top4 }, end: { x: kx, y }, thickness: 1, color: ink });
  box(pg, L, top4, CW, top4 - y, 1.5);

  // Section V
  const top5 = y; y -= 13;
  txt(pg, 'Section V. Additional Comments and Attachments', L + 6, y, 10.5, c.bold); txt(pg, '(these are an integral part of the report)', L + 265, y, 7, c.reg); y -= 12;
  y = para(pg, n.comments || '', L + 6, y, CW - 12, 8.5, c.bold, 1.25);
  y = Math.min(y, top5 - 62);
  txt(pg, 'Attachments', L + 6, y, 8, c.reg);
  pg.drawLine({ start: { x: L + 55, y: y - 2 }, end: { x: R - 8, y: y - 2 }, thickness: 0.6, color: ink });
  if (n.attachments?.trim()) txt(pg, n.attachments, L + 58, y, 8, c.bold);
  y -= 8;
  box(pg, L, top5, CW, top5 - y, 1.5);

  // Signatures (left blank for seller and buyer)
  const top6 = y, h6 = Math.max(70, y - 60), half = L + CW / 2;
  box(pg, L, top6, CW, h6 > top6 - 60 ? top6 - 60 : h6, 1.5);
  const bottom6 = top6 - (h6 > top6 - 60 ? top6 - 60 : h6);
  pg.drawLine({ start: { x: half, y: top6 }, end: { x: half, y: bottom6 }, thickness: 1, color: ink });
  let sy = top6 - 12;
  txt(pg, 'Signature of Seller(s)', L + 6, sy, 9.5, c.bold);
  para(pg, 'or Owner(s) if refinancing. Seller discloses to the buyer all information, to their knowledge, regarding W.D.I. infestation, damage, repair, and treatment history.', L + 6, sy - 10, CW / 2 - 12, 6.8, c.reg, 1.2);
  txt(pg, 'Signature of Buyer.', half + 6, sy, 9.5, c.bold);
  para(pg, 'The undersigned hereby acknowledges receipt of a copy of both page 1 and page 2 of this report and understands the information reported.', half + 6, sy - 10, CW / 2 - 12, 6.8, c.reg, 1.2);
  sy = bottom6 + 8; txt(pg, 'X', L + 6, sy, 9, c.reg); txt(pg, 'X', half + 6, sy, 9, c.reg);
  txt(pg, NPMA_FOOT, L, 22, 5.5, c.reg, grey); txt(pg, NPMA_FOOT2, L, 15, 5.5, c.reg, grey); txt(pg, 'Page 1 of 2', R - 40, 18, 7, c.bold);

  // Page 2: consumer information
  const p2 = pdf.addPage([W, H]); let y2 = H - 70;
  txt(p2, 'Important Consumer Information Regarding', L + 10, y2, 14, c.reg); y2 -= 17;
  txt(p2, 'the Scope and Limitations of the Inspection', L + 10, y2, 14, c.reg); y2 -= 20;
  y2 = para(p2, "Please read this entire page as it is part of this report. Please refer to the NPMA Suggested Guidelines for instructions on completing this report. This report is not a guarantee or warranty as to the absence of wood destroying insects nor is it a structural integrity report. The inspector's training and experience do not qualify the inspector in damage evaluation or any other building construction technology and/or repair.",
    L + 10, y2, CW - 20, 9.5, c.reg, 1.3) - 8;
  CONSUMER_INFO.forEach(([head, body], i) => {
    txt(p2, `${i + 1}.`, L + 14, y2, 8.5, c.reg);
    for (const l of wrap(head, c.bold, 8.5, CW - 46)) { txt(p2, l, L + 32, y2, 8.5, c.bold); y2 -= 10.5; }
    if (body) for (const l of wrap(body, c.reg, 8.5, CW - 46)) { txt(p2, l, L + 32, y2, 8.5, c.reg); y2 -= 10.5; }
    y2 -= 6;
  });
  txt(p2, NPMA_FOOT, L, 22, 5.5, c.reg, grey); txt(p2, NPMA_FOOT2, L, 15, 5.5, c.reg, grey); txt(p2, 'Page 2 of 2', R - 40, 18, 7, c.bold);
  stampRevised(pdf, c.bold, f.revised);
  return await pdf.save();
}

export async function renderMoisture(m: Moisture, f: FormInfo): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Moisture Inspection Report - ${f.property[0]}`); pdf.setAuthor(COMPANY.name);
  const c = await fonts(pdf);
  const W = 612, H = 792, L = 40, R = W - 40, CW = R - L;
  const pg = pdf.addPage([W, H]);
  let y = H - 40;
  box(pg, L, y, CW, 28, 1.2); const t = 'MOISTURE INSPECTION REPORT';
  txt(pg, t, L + (CW - c.bold.widthOfTextAtSize(t, 15)) / 2, y - 20, 15, c.bold); y -= 32;

  const mid = L + CW / 2;
  box(pg, L, y, CW / 2, 80, 1.2); box(pg, mid, y, CW / 2, 56, 1.2); box(pg, mid, y - 56, CW / 2, 24, 1.2);
  txt(pg, 'NAME & ADDRESS OF INSPECTION COMPANY', L + 5, y - 11, 7.5, c.reg);
  [COMPANY.name, COMPANY.street, COMPANY.city].forEach((s, i) => txt(pg, s, L + 5, y - 22 - i * 10, 8, c.reg));
  txt(pg, 'ADDRESS OF PROPERTY INSPECTED', mid + 5, y - 11, 7.5, c.reg);
  txt(pg, f.property[0], mid + 5, y - 22, 8, c.reg); txt(pg, f.property[1], mid + 5, y - 32, 8, c.reg);
  txt(pg, `DATE OF INSPECTION ${f.date}`, mid + 5, y - 72, 7.5, c.reg); txt(pg, `INSPECTION FEE: $${Number(f.fee).toFixed(0)}`, mid + 150, y - 72, 7.5, c.reg);
  y -= 84;

  const yn = (v: boolean | null) => [`YES ${v === true ? '[X]' : '[ ]'}`, `NO ${v === false ? '[X]' : '[ ]'}`];
  const top1 = y; y -= 14;
  y = para(pg, 'BASED ON A CAREFUL INSPECTION OF THE READILY ACCESSIBLE AREAS OF THE UNDERSTRUCTURE (AS DESCRIBED ON THE REVERSE SIDE) OF THE PROPERTY LISTED ABOVE:', L + 6, y, CW - 12, 10, c.reg, 1.2) - 8;
  const q = (s: string, v: boolean | null) => {
    const start = y; y = para(pg, s, L + 30, y, CW - 190, 8, c.reg, 1.3);
    const [a, b] = yn(v); const ay = start - (start - y - 10.4);
    txt(pg, a, R - 150, ay, 8, c.bold); txt(pg, b, R - 70, ay, 8, c.bold); y -= 8;
  };
  q('There is evidence of the presence of wood destroying fungi below the floor level of the first main floor.', m.fungi);
  q('There is evidence of the presence of excessive moisture conditions below the floor level of the first main floor. (If yes, describe under comments)', m.excessive);
  q('At the time of our inspection, there were visible damaged wooden members below the floor level of the first main floor caused by fungi.', m.damaged);
  box(pg, L, top1, CW, top1 - y, 1.2);

  const top2 = y; y -= 14;
  txt(pg, 'IF ANY DAMAGE IS OBSERVED (AS SHOWN ABOVE) THAT DAMAGE WILL (CHECK ONE BELOW):', L + 6, y, 9.5, c.reg); y -= 15;
  const opt = (on: boolean, s: string) => { y = para(pg, `${on ? '[X]' : '[ ]'} ${s}`, L + 30, y, CW - 50, 8, c.reg, 1.3) - 5; };
  opt(m.correction === 'this', 'Be corrected or has been corrected by this company.');
  opt(m.correction === 'another', 'Be corrected by another company, see attached contract.');
  opt(m.correction === 'not', 'NOT be corrected by this company which recommends that damage be evaluated by a qualified building expert and that needed repairs be made.');
  box(pg, L, top2, CW, top2 - y, 1.2);

  const top3 = y; y -= 14;
  txt(pg, 'WERE ANY AREAS OF THE UNDERSTRUCTURE OBSTRUCTED OR', L + 6, y, 9.5, c.reg);
  const [oy, on] = yn(m.obstructed); txt(pg, oy, L + 330, y, 8, c.bold); txt(pg, on, R - 70, y, 8, c.bold); y -= 11;
  txt(pg, 'INACCESSIBLE?', L + 6, y, 9.5, c.reg); y -= 10; txt(pg, '(If yes, describe under comments)', L + 6, y, 7.5, c.reg); y -= 6;
  box(pg, L, top3, CW, top3 - y, 1.2);

  const top4 = y; y -= 10;
  txt(pg, 'COMMENTS', L + 5, y, 7, c.reg); y -= 10;
  y = para(pg, m.comments || '', L + 5, y, CW - 10, 8, c.reg, 1.3);
  y = Math.min(y, top4 - 60) - 4;
  box(pg, L, top4, CW, top4 - y, 1.2);

  const top5 = y, h5 = 70;
  box(pg, L, top5, CW, h5, 1.2);
  const sig = await pdf.embedPng(f.signature); const sh = 34, sw = Math.min(150, sig.width * (sh / sig.height));
  pg.drawImage(sig, { x: L + 200, y: top5 - h5 + 22, width: sw, height: sh });
  txt(pg, 'SIGNATURE OF INSPECTOR:', L + 6, top5 - h5 + 12, 9.5, c.reg);
  pg.drawLine({ start: { x: L + 140, y: top5 - h5 + 10 }, end: { x: R - 8, y: top5 - h5 + 10 }, thickness: 0.6, color: ink });
  txt(pg, `${f.inspector}  (Lic. ${f.license})`, L + 360, top5 - h5 + 14, 8, c.reg, grey);
  y = top5 - h5 - 4;

  const top6 = y; y -= 12;
  y = para(pg, 'This report shall not be valid until the following statement of the property owner(s) or their duly authorized representatives is signed:', L + 4, y, CW - 8, 9.5, c.reg, 1.2) - 2;
  y = para(pg, 'THE UNDERSIGNED OWNER(S) OF THE ABOVE DESCRIBED INSPECTED PROPERTY HEREBY ACKNOWLEDGE THAT THEY ARE UNAWARE OF ANY PREVIOUS MOISTURE DAMAGE OR DIFFICULTIES INVOLVING MOISTURE THROUGHOUT THEIR OWNERSHIP OF SAID PROPERTY, OTHER THAN AS REPORTED ABOVE.', L + 30, y, CW - 60, 9.5, c.reg, 1.2) - 26;
  txt(pg, 'DATE:', L + 6, y, 9.5, c.reg); pg.drawLine({ start: { x: L + 36, y: y - 2 }, end: { x: L + 110, y: y - 2 }, thickness: 0.6, color: ink });
  txt(pg, 'PROPERTY OWNER:', L + 116, y, 9.5, c.reg); pg.drawLine({ start: { x: L + 210, y: y - 2 }, end: { x: L + 330, y: y - 2 }, thickness: 0.6, color: ink });
  txt(pg, 'PROPERTY OWNER:', L + 338, y, 9.5, c.reg); pg.drawLine({ start: { x: L + 432, y: y - 2 }, end: { x: R - 6, y: y - 2 }, thickness: 0.6, color: ink });
  y -= 10; box(pg, L, top6, CW, top6 - y, 1.2);

  const top7 = y - 4; y = top7 - 12;
  txt(pg, 'ACKNOWLEDGEMENT: Purchaser acknowledges that he has received a copy of this report.', L + 4, y, 9.5, c.reg); y -= 32;
  txt(pg, 'DATE ACKNOWLEDGED:', L + 6, y, 9.5, c.reg); pg.drawLine({ start: { x: L + 120, y: y - 2 }, end: { x: L + 230, y: y - 2 }, thickness: 0.6, color: ink });
  txt(pg, "PURCHASER'S SIGNATURE:", L + 240, y, 9.5, c.reg); pg.drawLine({ start: { x: L + 370, y: y - 2 }, end: { x: R - 6, y: y - 2 }, thickness: 0.6, color: ink });
  y -= 10; box(pg, L, top7, CW, top7 - y, 1.2);
  stampRevised(pdf, c.bold, f.revised);
  return await pdf.save();
}

// ---------- pre-listing report (blocks built by the app, laid out like the proposal) ----------
export type Block = { kind: 'h' | 'sub' | 'p' | 'small' | 'alert' | 'li' | 'row' | 'photo' | 'seen' | 'plan'; text: string; right?: string; bold?: boolean; photos?: unknown; map?: unknown };
/** title: PDF title and footer (default the pre-listing report; the buyer-side drawing uses its own). */
export type ReportDoc = { brand: string; date: string; customerLines: string[]; blocks: Block[]; logo?: string; title?: string };

export async function renderReport(doc: ReportDoc, number: number, revised?: string, photos: Map<string, Uint8Array> = new Map()): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const title = doc.title ?? 'Pre-Listing Inspection Report';
  pdf.setTitle(`${title} #${number}`); pdf.setAuthor(COMPANY.name);
  const reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 612, H = 792, M = 50, CW = W - 2 * M;
  const ink2 = rgb(0.2, 0.2, 0.2), muted = rgb(0.4, 0.42, 0.44), green = rgb(0.553, 0.753, 0.247), greenTint = rgb(0.953, 0.976, 0.918);
  const topBar = (pg: PDFPage) => pg.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: green });
  let page: PDFPage = pdf.addPage([W, H]); topBar(page); let y = H - M;
  const ensure = (h: number) => { if (y - h < M + 20) { page = pdf.addPage([W, H]); topBar(page); y = H - M; } };
  const text = (s: string, x: number, size: number, f = reg, color = ink2) => page.drawText(clean(s), { x, y, size, font: f, color });
  const p = (s: string, size: number, f = reg, color = ink2, indent = 0, gap = 4) => {
    for (const l of wrap(s, f, size, CW - indent)) { ensure(size + 3); y -= size + 3; text(l, M + indent, size, f, color); }
    y -= gap;
  };
  let logoH = 0;
  if (doc.logo && doc.logo.length < 60_000) {
    try {
      const img = await pdf.embedPng(Uint8Array.from(atob(doc.logo), ch => ch.charCodeAt(0)));
      const lw = 170, lh = img.height * (lw / img.width); logoH = lh;
      page.drawImage(img, { x: M, y: H - M - lh, width: lw, height: lh });
    } catch { logoH = 0; }
  }
  if (logoH) y -= logoH; else { y -= 20; text(doc.brand, M, 20, bold); }
  const right = [...doc.customerLines.slice(0, 1), `Report #${number}`, doc.date, ...doc.customerLines.slice(1)];
  let ry = H - M - 12;
  for (const [i, l] of right.entries()) {
    const f = i === 0 ? bold : reg, size = i === 0 ? 12 : 10, s = clean(l).slice(0, 70);
    page.drawText(s, { x: W - M - f.widthOfTextAtSize(s, size), y: ry, size, font: f, color: i ? muted : ink2 }); ry -= i === 0 ? 15 : 13;
  }
  y -= 16; text(`${COMPANY.name} | ${COMPANY.street}, ${COMPANY.city}`, M, 9, reg, muted);
  y -= 12; text(`License #${COMPANY.license} | ${COMPANY.phone} | ${COMPANY.email}`, M, 9, reg, muted);
  y = Math.min(y, ry) - 14;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 2, color: green }); y -= 8;
  for (const b of doc.blocks) {
    switch (b.kind) {
      case 'h': ensure(44); y -= 14; p(b.text.toUpperCase(), 11.5, bold, ink2, 0, 0); y -= 4;
        page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1.5, color: green }); y -= 6; break;
      case 'sub': ensure(30); y -= 6; page.drawRectangle({ x: M, y: y - 13, width: 3, height: 12, color: green });
        for (const l of wrap(b.text, bold, 11, CW - 10)) { ensure(14); y -= 14; text(l, M + 9, 11, bold); } y -= 3; break;
      case 'p': p(b.text, 10); break;
      case 'small': p(b.text, 8.5, reg, muted); break;
      case 'alert': {
        // Boxed, bold warning the agent can't miss (Nathan 2026-12-15): amber box, thick red-orange bar, IMPORTANT label.
        const size = 12, pad = 10, ls = wrap(b.text, bold, size, CW - 2 * pad - 8), h = 14 + ls.length * (size + 4) + 2 * pad;
        ensure(h + 10); y -= 6;
        const top = y, warn = rgb(0.8, 0.27, 0.05);
        page.drawRectangle({ x: M, y: top - h, width: CW, height: h, color: rgb(1, 0.95, 0.85), borderColor: warn, borderWidth: 1.5 });
        page.drawRectangle({ x: M, y: top - h, width: 6, height: h, color: warn });
        y = top - pad - 9; text('IMPORTANT', M + pad + 8, 9, bold, warn);
        for (const l of ls) { y -= size + 4; text(l, M + pad + 8, size, bold, ink2); }
        y = top - h - 8; break;
      }
      case 'li': {
        const lines = wrap(b.text, reg, 10, CW - 14);
        lines.forEach((l, i) => { ensure(13); y -= 13; if (i === 0) text('\u2022', M + 2, 10); text(l, M + 14, 10); }); y -= 3; break;
      }
      case 'row': {
        ensure(18); y -= b.bold ? 19 : 15; const f = b.bold ? bold : reg, size = b.bold ? 11 : 10, r = clean(b.right ?? '');
        const rx = M + 14;
        if (b.bold) page.drawRectangle({ x: rx - 8, y: y - 6, width: W - M - rx + 12, height: 20, color: greenTint, borderColor: green, borderWidth: 0.75 });
        text(wrap(b.text, f, size, CW - 120)[0], rx, size, f);
        page.drawText(r, { x: W - M - f.widthOfTextAtSize(r, size) - (b.bold ? 2 : 0), y, size, font: f, color: ink2 }); break;
      }
      case 'plan': {
        // The drawing (Nathan 2026-12-15), same as on proposals.
        const map = cleanPlan(b.map);
        if (!map) break;
        if (b.text) p(b.text, 8.5, reg, muted);
        const h = 300; ensure(h + 10); y -= 4;
        page.drawRectangle({ x: M, y: y - h, width: CW, height: h, borderColor: rgb(0.85, 0.85, 0.85), borderWidth: 0.75 });
        drawPlan(page, map, { x: M, y: y - h, w: CW, h }, reg, bold, true);
        y -= h + 8;
        for (const l of legendLines(map, false)) p(l.text, 9, l.bold ? bold : reg, ink2, 4, 0);
        y -= 4; break;
      }
      case 'seen': {
        // The rep's own photos of this home (Nathan 2026-12-15): two per row, larger than past-work photos, the rep's note under each.
        const imgs = [];
        for (const ph of cleanSeen(b.photos).filter(q => photos.has(q.path))) {
          try { imgs.push({ img: await pdf.embedJpg(photos.get(ph.path)!), note: ph.caption }); } catch { /* skip */ }
        }
        const GAP = 14, cellW = (CW - GAP) / 2, cellH = Math.round(cellW * 0.75);
        for (let i = 0; i < imgs.length; i += 2) {
          const row = imgs.slice(i, i + 2).map(it => ({ ...it, lines: wrap(it.note, reg, 9.5, cellW).filter(Boolean).slice(0, 5) }));
          const tall = cellH + 8 + Math.max(...row.map(r => r.lines.length)) * 12 + 10;
          ensure(tall); y -= 6;
          for (const [j, it] of row.entries()) {
            const sc = Math.min(cellW / it.img.width, cellH / it.img.height), w = it.img.width * sc, h = it.img.height * sc, x = M + j * (cellW + GAP);
            page.drawImage(it.img, { x, y: y - cellH, width: w, height: h }); // left and bottom: the note starts under the photo
            it.lines.forEach((l, k) => page.drawText(clean(l), { x, y: y - cellH - 14 - k * 12, size: 9.5, font: reg, color: ink2 }));
          }
          y -= tall - 6;
        }
        break;
      }
      case 'photo': {
        // Past-work photos the inspector picked for this item (Nathan 2026-12-11), two per row, caption under each.
        const imgs = [];
        for (const ph of cleanBlockPhotos(b.photos).filter(q => photos.has(q.path))) {
          try { imgs.push({ img: ph.path.endsWith('.png') ? await pdf.embedPng(photos.get(ph.path)!) : await pdf.embedJpg(photos.get(ph.path)!), caption: ph.caption }); } catch { /* skip */ }
        }
        const GAP = 10, cellW = (CW - 14 - GAP) / 2, cellH = Math.round(cellW * 0.62), x0 = M + 14;
        for (let i = 0; i < imgs.length; i += 2) {
          ensure(cellH + 26); y -= 4;
          for (const [j, it] of imgs.slice(i, i + 2).entries()) {
            const sc = Math.min(cellW / it.img.width, cellH / it.img.height), w = it.img.width * sc, h = it.img.height * sc, x = x0 + j * (cellW + GAP);
            page.drawImage(it.img, { x: x + (cellW - w) / 2, y: y - cellH + (cellH - h) / 2, width: w, height: h });
            let cap = clean(it.caption);
            while (cap.length > 4 && reg.widthOfTextAtSize(cap, 8) > cellW) cap = cap.replace(/\.\.\.$/, '').slice(0, -1).trimEnd() + '...';
            if (cap) page.drawText(cap, { x: x + cellW / 2 - reg.widthOfTextAtSize(cap, 8) / 2, y: y - cellH - 10, size: 8, font: reg, color: muted });
          }
          y -= cellH + 18;
        }
        break;
      }
    }
  }
  const pages = pdf.getPages();
  pages.forEach((pg, i) => {
    pg.drawLine({ start: { x: M, y: 40 }, end: { x: W - M, y: 40 }, thickness: 0.75, color: green });
    pg.drawText(clean(`Talent Pest Control | ${title} #${number}${revised ? ` | ${revised}` : ''} | Page ${i + 1} of ${pages.length}`), { x: M, y: 28, size: 8, font: reg, color: muted });
  });
  stampRevised(pdf, bold, revised);
  return await pdf.save();
}

// ---------- photo report (CompanyCam photos from the inspection day) ----------
export type PhotoItem = { bytes: Uint8Array; caption: string };
/** Six photos a page with a caption under each, headed like the other reports. JPEGs from CompanyCam (PNG also works). */
export async function renderPhotos(items: PhotoItem[], f: Pick<FormInfo, 'date' | 'property' | 'inspector' | 'revised'>, number: number): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Photo Report - ${f.property[0]}`); pdf.setAuthor(COMPANY.name);
  const reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 612, H = 792, M = 40, green = rgb(0.553, 0.753, 0.247), muted = rgb(0.4, 0.42, 0.44);
  const cols = 2, rows = 3, gap = 14, headH = 70, capH = 22;
  const cellW = (W - 2 * M - gap) / cols, cellH = (H - 2 * M - headH - 20 - gap * (rows - 1)) / rows, imgH = cellH - capH;
  let page: PDFPage | null = null; let n = 0;
  for (const it of items) {
    if (n % (cols * rows) === 0) {
      page = pdf.addPage([W, H]);
      page.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: green });
      page.drawText('Photo Report', { x: M, y: H - M - 6, size: 18, font: bold });
      page.drawText(clean(`${f.property[0]}, ${f.property[1]}`), { x: M, y: H - M - 26, size: 10, font: reg, color: muted });
      page.drawText(clean(`WDI #${number} | Inspected ${f.date} by ${f.inspector} | ${COMPANY.name} ${COMPANY.phone}`), { x: M, y: H - M - 40, size: 9, font: reg, color: muted });
      page.drawLine({ start: { x: M, y: H - M - 50 }, end: { x: W - M, y: H - M - 50 }, thickness: 1.5, color: green });
    }
    const i = n % (cols * rows), cx = M + (i % cols) * (cellW + gap), top = H - M - headH - Math.floor(i / cols) * (cellH + gap);
    try {
      const img = it.bytes[0] === 0x89 ? await pdf.embedPng(it.bytes) : await pdf.embedJpg(it.bytes);
      const s = Math.min(cellW / img.width, imgH / img.height), w = img.width * s, h = img.height * s;
      page!.drawImage(img, { x: cx + (cellW - w) / 2, y: top - h, width: w, height: h });
    } catch { page!.drawText('(photo could not be shown)', { x: cx + 4, y: top - 20, size: 9, font: reg, color: muted }); }
    wrap(it.caption, reg, 8.5, cellW).slice(0, 2).forEach((l, k) =>
      page!.drawText(l, { x: cx, y: top - imgH - 11 - k * 10, size: 8.5, font: reg, color: rgb(0.2, 0.2, 0.2) }));
    n++;
  }
  const pages = pdf.getPages();
  pages.forEach((pg, i) => pg.drawText(clean(`Talent Pest Control | Photo Report, WDI #${number} | Page ${i + 1} of ${pages.length}`), { x: M, y: 24, size: 8, font: reg, color: muted }));
  stampRevised(pdf, bold, f.revised);
  return await pdf.save();
}
