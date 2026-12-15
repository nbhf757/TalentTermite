// Office email wording for buyer-side (TMR) WDI drafts, Nathan's exact text (2026-12-11). Pure, so the app's tests cover it.
// Three templates: clear, findings with a proposal, findings with a proposal that includes Sentricon.
// Clear leaves out the warranty paragraph on condos. The obstruction notice is added when the inspector flags
// wiring, plumbing or ductwork in the way of repairs.
// Only the fields used here (forms.ts imports pdf-lib, which the app's type check can't load).
type Npma = { live?: { on: boolean }; recommend?: { on: boolean } };
type Moisture = { fungi: boolean | null; excessive: boolean | null; damaged: boolean | null; correction: string };

export type TmrTemplate = 'clear' | 'proposal' | 'sentricon';
export type TmrOptions = { condo: boolean; sentricon: boolean; blocksRepairs: boolean;
  /** Obstructions to potential repairs picked by the inspector, as one sentence (Nathan 2026-12-15). */
  repairBlocks?: string | null };

/** Findings that need the customer's attention: treatment recommended, live insects, or moisture/fungi Talent corrects.
 *  Evidence or old damage with "no action" (e.g. Sentricon already installed) stays clear. */
export function hasFindings(n: Npma, m: Moisture): boolean {
  return !!(n.recommend?.on || n.live?.on || m.fungi === true || m.excessive === true || (m.damaged === true && m.correction === 'this'));
}

export function pickTemplate(n: Npma, m: Moisture, o: Pick<TmrOptions, 'sentricon'>): TmrTemplate {
  if (!hasFindings(n, m)) return 'clear';
  return o.sentricon ? 'sentricon' : 'proposal';
}

const P = (s: string) => `<p>${s}</p>`;

const CLEAR_OPEN = 'The requested termite and moisture inspection has been completed with satisfactory findings. Attached you will find our termite and moisture reports, as well as an invoice for the inspection.';
const CLEAR_WARRANTY = 'Please be sure to forward the Buyer\'s FREE 1-YEAR Termite Warranty also included with your documents. The warranty must be activated within 45 days after closing and will not go into effect until the post-settlement inspection is completed.';
const CLEAR_CLOSE = [
  'Let us know if you have any questions or need any additional information.',
  // Nathan 2026-12-11: reviewtalenttermite.com isn't a real site; no link until he gives the Google review link.
  'If you feel we have earned it, please take a minute to leave us a review on Google!',
  'It was a pleasure doing business with you!',
];

const FINDINGS_OPEN = 'The requested termite and moisture inspection has been completed with <strong>FINDINGS THAT REQUIRE YOUR ATTENTION!</strong> Please review all documents and photos for more details.';
const PROPOSAL_BODY = [
  'Attached are the termite and moisture reports, invoice for the inspection, photos from our inspection, and a proposal for treatment and/or needed repairs.',
  'Work <strong>CAN NOT</strong> be scheduled until our office has confirmed receipt of the signed service proposal.',
  'The proposal <strong>MUST</strong> be signed by the owner of the home or the person or persons legally authorized to make these specific decisions and returned to our office. Work will be scheduled promptly upon receipt of the signed proposal.',
];
const SENTRICON_BODY = [
  'Attached you will find the termite and moisture reports, invoice for the inspection, photos from our inspection, as well as a proposal for treatment and/or needed repairs, and the Sentricon Buyer/Seller Activation form.',
  '<strong>NOTE:</strong> The Sentricon Buyer/Seller form is a brief explanation of the Sentricon System. This form <strong>MUST</strong> be completed and returned to our office along with the signed proposal to ensure both the buyer and seller are aware of the servicing and renewal process and requirements.',
  'We thank you in advance for your assistance and look forward to completing these services for you and your client(s).',
];
const FINDINGS_CLOSE = 'If you have any questions, please feel free to contact us. We appreciate the opportunity to serve you!';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const OBSTRUCTION = [
  '<strong>NOTICE: OBSTRUCTION OF REPAIRS DUE TO WIRING, PLUMBING, OR DUCTWORK</strong>',
  'Wiring, plumbing, or ductwork is obstructing the scheduled wood repairs and must be temporarily relocated prior to repairs being scheduled. Please review the photo report provided for specific locations.',
  'It is the customer\'s responsibility to hire and obtain a contractor to complete this work.',
  'Failure to address these obstructions in advance may result in additional charges, at the customer\'s expense, if Talent Pest Control is required to coordinate relocation with a third-party vendor.',
];

/** Body paragraphs (HTML) of the buyer-side draft, after the greeting and before the signature. */
export function tmrBody(t: TmrTemplate, o: TmrOptions): string {
  const parts: string[] = [];
  if (t === 'clear') {
    parts.push(CLEAR_OPEN);
    if (!o.condo) parts.push(CLEAR_WARRANTY);
    parts.push(...CLEAR_CLOSE);
  } else {
    // Sentricon version has no findings opener (Nathan 2026-12-11: use it exactly as sent).
    parts.push(...(t === 'sentricon' ? SENTRICON_BODY : [FINDINGS_OPEN, ...PROPOSAL_BODY]), FINDINGS_CLOSE);
  }
  if (o.blocksRepairs && t !== 'clear') parts.push(...OBSTRUCTION);
  if (o.repairBlocks) parts.push(esc(o.repairBlocks));
  return parts.map(P).join('');
}

// ---------- pre-listing (agent) email ----------
export type ListingFacts = { must_items: number; must_priced: boolean; must_notes: boolean; borderline: boolean; home_priced: boolean };
/** Pre-listing email paragraphs that say exactly what the report prices (Nathan 2026-12-15): must-fix is priced or
 *  explained, borderline is never priced (a conversation), and the "conditions change" warning is called out. */
export function listingParagraphs(f: ListingFacts, repairBlocks?: string | null): string {
  const out: string[] = [];
  let s = 'The pre-listing report lists what will need to be fixed for the WDI, borderline items that may come up at the buyer\'s inspection, and other things our inspector noticed.';
  if (f.must_priced) s += ` It includes our price to correct the must-fix items${f.must_notes ? ', with a note on any must-fix item we did not price' : ''}.`;
  else if (f.must_items) s += ' None of the must-fix items are priced; the report has a note on each one.';
  if (f.home_priced) s += ' It also prices some of the items a home inspector may flag.';
  out.push(`<p>${s} We are glad to schedule any of the work before the home goes on the market.</p>`);
  if (repairBlocks) out.push(`<p>${esc(repairBlocks)}</p>`);
  if (f.borderline) {
    out.push('<p>We did not price the borderline items, because whether they are needed depends on conditions at the time of the buyer\'s inspection. We are happy to talk through the options with you.</p>');
    out.push('<p style="border-left:5px solid #cc4510;background:#fff3d9;padding:10px 12px;font-weight:bold;font-size:15px">IMPORTANT: Borderline conditions can change a great deal between inspections, especially after heavy rain or a change of season.</p>');
  }
  return out.join('');
}

