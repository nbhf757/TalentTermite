// Sends a signed proposal to the server (Edge Function submit-proposal), which saves it, makes the PDF,
// and emails the customer. Signing works offline: the signed proposal waits on the device and is sent
// as soon as the rep is signed in and online. A retry never creates a second proposal (client_ref).
import type { Section } from './footprint';
import { computeSection, countsExterior, exteriorLf } from './footprint';
import type { Answers } from './inspection';
import { buildProposalDoc, proposalView, savedLines, type ProposalInput } from './proposalDoc';
import { supabase } from './supabase';
import { crewMap, proposalPlan } from './crewMarks';
import { sectionIsExtra } from '../screens/DrawingScreen';
import type { Photo } from './pastWork';
import { proposalScene, type Scene } from './crawl3d';
import { photoThumb } from './repPhotos';

export type SubmitResult = { proposal_id: string; number: number; status: 'sent' | 'signed'; emailed: boolean; email_note?: string;
  fr?: { document_id?: string; task_ids?: string[]; note?: string }; sign_emailed?: boolean; sign_note?: string };

export type SubmitInput = ProposalInput & {
  clientRef: string; sections: Section[]; answers: Answers;
  customerSig: string | null; repSig: string | null; signedAt: string | null; // all null = save unsigned
  customerPrintName?: string; // printed under the customer's signature
  ack?: boolean; // the customer ticked both acknowledgments (state sheet read, right to cancel)
  photos?: Photo[]; // synced past-work photos (Nathan 2026-12-10)
  crawl3d?: Scene | null; // from customerScene(), when the rep included the 3D view
};

/** The 3D crawl space for the customer's link, with small copies of the photos tied to a spot. Never holds up a send. */
export async function customerScene(i: ProposalInput & { sections: Section[]; answers: Answers }): Promise<Scene | null> {
  try {
    const { packages, fullTotal } = proposalView(i);
    const s = proposalScene({ sections: i.sections, isExtra: sectionIsExtra, packages, total: fullTotal, view: i.work.view3d, answers: i.answers });
    if (!s) return null;
    const ids = new Set([...s.today, ...s.plan].flatMap(x => x.marks)), photos: NonNullable<Scene['photos']> = [];
    for (const p of i.work.repPhotos ?? []) if (p.spot && ids.has(p.spot)) { const src = await photoThumb(p); if (src) photos.push({ spot: p.spot, note: p.note.trim(), src }); }
    return photos.length ? { ...s, photos } : s;
  } catch (e) { console.error('3D view left out', e); return null; }
}

export function buildSubmission(i: SubmitInput) {
  const v = proposalView(i);
  return {
    client_ref: i.clientRef,
    brand: i.brand,
    customer: i.customer,
    signed_at: i.signedAt,
    price_book: { source: i.book.source, loaded_at: i.book.loadedAt },
    quote: {
      subtotal: v.quote.subtotal, discount_pct: v.quote.discountPct, discount_amount: v.quote.discountAmount,
      total: v.quote.total, discount_status: v.quote.discountStatus, approver: i.work.approver || null,
      down_amount: v.down.amount, down_pct: v.down.pct,
    },
    payment_method: i.method,
    lines: savedLines(i),
    drawings: i.sections.map(s => {
      const r = computeSection(s);
      return {
        area_type: s.areaType, label: s.label ?? null, include_in_totals: s.includeInTotals,
        walls: s.walls.map(w => ({ len_ft: w.lengthFt, dir_deg: w.dirDeg })),
        calc_perimeter_lf: r.calcPerimeterLf, calc_area_sf: r.calcAreaSf,
        override_perimeter_lf: s.overridePerimeterLf ?? null, override_area_sf: s.overrideAreaSf ?? null,
        override_reason: s.overrideReason ?? null, closure_gap_ft: r.closureGapFt,
        counts_exterior: countsExterior(s), shared_wall_lf: s.sharedWallLf ?? null, exterior_lf: exteriorLf(s),
      };
    }),
    crew_map: crewMap(i.sections, sectionIsExtra),
    answers: Object.entries(i.answers).map(([point_key, a]) => ({ point_key, answer: a.value, notes: a.note ?? null })),
    comments: i.comments,
    top_down_ack: !!i.work.topDownAck,
    doc: {
      ...buildProposalDoc({ ...i, plan: proposalPlan(i.sections, sectionIsExtra), photos: i.photos ?? [], signed: !!i.signedAt }, i.signedAt ? new Date(i.signedAt) : new Date()),
      ...(i.crawl3d ? { crawl3d: i.crawl3d } : {}),
    },
    // Everything needed to reopen this proposal later on any device (signatures are never included).
    app_draft: { v: 1, brand: i.brand, customer: i.customer, sections: i.sections, answers: i.answers, comments: i.comments, work: i.work },
    signatures: i.signedAt && i.customerSig && i.repSig ? { customer: i.customerSig, rep: i.repSig, ack: !!i.ack, ...(i.customerPrintName?.trim() ? { customer_name: i.customerPrintName.trim().slice(0, 80) } : {}) } : null,
  };
}

export async function submitProposal(payload: ReturnType<typeof buildSubmission> & { email_to_sign?: boolean; drawing_image?: string | null }): Promise<SubmitResult> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data: s } = await supabase.auth.getSession();
  if (!s.session) throw new Error('Sign in to send this proposal to the office.');
  if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Error('Offline. It will send when you are back online.');
  const { data, error } = await supabase.functions.invoke('submit-proposal', { body: payload });
  if (error) {
    let msg = error.message;
    try { const body = await (error as { context?: Response }).context?.json(); if (body?.error) msg = body.error; } catch { /* keep message */ }
    throw new Error(msg);
  }
  return data as SubmitResult;
}
