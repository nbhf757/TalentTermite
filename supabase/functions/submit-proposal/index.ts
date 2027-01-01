// Saves a proposal from the rep app and renders its PDF. Signed: status 'signed', signatures saved, customer emailed.
// Unsigned (no signatures sent): status 'sent', PDF ends with blank signature lines. Saving again with the same client_ref
// updates an unsigned proposal (e.g. the customer signs later); a signed proposal is never changed.
// The rep path requires a signed-in Talent user (checked in code). Writes with the service role because signatures are server-written only.
// Email: Microsoft 365 (Graph) as office@, when the MS_* and MAIL_FROM secrets are set. Without them the proposal still saves.
// Request: POST the payload from app/src/lib/submit.ts (buildSubmission).
// Response: { proposal_id, number, status, emailed, email_note? }
// Email to sign (Nathan 2026-11-24): an unsigned save with email_to_sign emails the customer the PDF and a private link
// (APP_URL/?sign=<token>, 30 days). The customer page calls this function with { action: 'view' | 'sign', token }.
// Those two actions need no login (the token is the key); everything else needs a signed-in Talent user.
// Signed outside the app (Nathan 2026-12-23): { action: 'record_signed' } files a PDF the customer signed on paper or in
// another tool (outside.ts checks it).
// Deployed with verify_jwt off for that reason: the rep path checks the user's JWT itself below.
import { pushDrawing } from './ccpush.ts';
import { checkProposal, approvalFor } from './checks.ts';
import { chosenBlocks, choiceTotals, financedBlocks, type Block, type Choice } from './choice.ts';
import { buildAddOns } from './frjob.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { PDFDocument, StandardFonts, concatTransformationMatrix, popGraphicsState, pushGraphicsState, rgb, type PDFFont, type PDFPage } from 'npm:pdf-lib@1.17.1';
import { buildBom, type Bom, type Recipe } from './bom.ts';
import { ACK, RIGHT_TO_CANCEL, STATEMENT, noticeOfCancellation, stampSchedule, type Contract } from './contract.ts';
import { signedEmail, viewEmail } from './notify.ts';
import { checkOutside, isMailScanner, type OutsideReq } from './outside.ts';
import { BOX_FILL, cleanMap, cleanPlan, fitter, gridStep, crowdedLines, lineMid, placeLabels, rgbOf, textLines, type CrewMap } from './crewmap.ts';
import { cleanBlockPhotos, cleanSeen, loadBlockPhotos, withPastWork } from './pastwork.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

type Doc = {
  brand: string; date: string; customerLines: string[]; blocks: Block[]; logo?: string; choice?: Choice;
  education?: string[];   // educational content attached after the last page (Nathan 2026-12-04)
  contract?: Contract;    // Virginia contract terms (Nathan 2026-12-29); proposals saved before them have none
  pastWork?: unknown;     // old "Our past work" section; photos now go under each item as 'photo' blocks (Nathan 2026-12-10)
  company: { legal: string; address: string; license: string; phone: string; email: string };
};
type Payload = {
  client_ref: string; brand: 'talent_pest' | 'talent_foundation'; signed_at: string | null;
  customer: Record<string, string | null>;
  price_book: { source: string; loaded_at: string | null };
  quote: { subtotal: number; discount_pct: number; discount_amount: number; total: number; discount_status: string; approver: string | null; down_amount: number; down_pct: number };
  payment_method: '' | 'check_cash' | 'card' | 'finance_sac' | 'finance_5yr';
  lines: Record<string, unknown>[]; drawings: Record<string, unknown>[];
  answers: { point_key: string; answer: string; notes: string | null }[];
  comments: string; top_down_ack: boolean; doc: Doc; app_draft?: Record<string, unknown> | null;
  signatures?: { customer: string; rep: string; customer_name?: string; ack?: boolean } | null;
  email_to_sign?: boolean;
  crew_map?: unknown;
  /** The drawing as a JPEG in the rep's own rep-photos folder (<user id>/<ms>-<n>.jpg), for CompanyCam (Nathan 2026-12-21). */
  drawing_image?: string | null;
};
/** What the sold-job steps need, from the rep's payload or from the saved proposal (customer signed online). */
type SoldInfo = { payment_method: Payload['payment_method']; doc: Doc; quote: { total: number; down_amount: number } };

// ---------- PDF ----------
// Standard fonts only cover WinAnsi; swap the few characters the app uses that it can't encode.
const clean = (s: string) => s
  .replace(/[\u2212\u2010\u2011]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
  .replace(/\u2026/g, '...').replace(/\u2265/g, '>=').replace(/\u2264/g, '<=')
  .replace(/[^\x20-\x7E\u00a0-\u00ff\u2013\u2014\u2022\u20ac\u2122]/g, '');

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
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

async function renderPdf(doc: Doc, number: number, sigs: { customer: Uint8Array; rep: Uint8Array | null } | null,
  names: { customer: string; rep: string }, signedAt: string | null, photos: Map<string, Uint8Array> = new Map()) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${doc.brand} proposal #${number}`); pdf.setAuthor(doc.company.legal);
  const reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 612, H = 792, M = 50, CW = W - 2 * M;
  // Talent brand colors (from the logos): charcoal and green.
  const ink = rgb(0.2, 0.2, 0.2), muted = rgb(0.4, 0.42, 0.44), green = rgb(0.553, 0.753, 0.247), greenTint = rgb(0.953, 0.976, 0.918);
  const topBar = (pg: PDFPage) => pg.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: green });
  let page: PDFPage = pdf.addPage([W, H]); topBar(page); let y = H - M;
  const ensure = (h: number) => { if (y - h < M + 20) { page = pdf.addPage([W, H]); topBar(page); y = H - M; } };
  const text = (s: string, x: number, size: number, f = reg, color = ink) => page.drawText(clean(s), { x, y, size, font: f, color });
  const para = (s: string, size: number, f = reg, color = ink, indent = 0, gap = 4) => {
    for (const l of wrap(s, f, size, CW - indent)) { ensure(size + 3); y -= size + 3; text(l, M + indent, size, f, color); }
    y -= gap;
  };

  // Header: logo on the left, proposal and customer on the right
  let logoH = 0;
  if (doc.logo && doc.logo.length < 60_000) {
    try {
      const img = await pdf.embedPng(Uint8Array.from(atob(doc.logo), c => c.charCodeAt(0)));
      const lw = 180, lh = img.height * (lw / img.width); logoH = lh;
      page.drawImage(img, { x: M, y: H - M - lh, width: lw, height: lh });
    } catch { logoH = 0; }
  }
  if (logoH) y -= logoH; else { y -= 20; text(doc.brand, M, 20, bold, ink); }
  const right = [`Proposal #${number}`, doc.date, ...doc.customerLines];
  let ry = H - M - 12;
  for (const [i, l] of right.entries()) {
    const f = i === 0 ? bold : reg, s = clean(l).slice(0, 70);
    page.drawText(s, { x: W - M - f.widthOfTextAtSize(s, 10), y: ry, size: 10, font: f, color: i ? muted : ink }); ry -= 13;
  }
  y -= 16; text(`${doc.company.legal} | ${doc.company.address}`, M, 9, reg, muted);
  y -= 12; text(`${doc.company.license} | ${doc.company.phone} | ${doc.company.email}`, M, 9, reg, muted);
  y = Math.min(y, ry) - 14;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 2, color: green }); y -= 8;

  for (let bi = 0; bi < doc.blocks.length; bi++) {
    const b = doc.blocks[bi];
    switch (b.kind) {
      case 'qr': {
        // Consecutive QR blocks sit side by side, each with its caption under it.
        const run: Block[] = [];
        while (bi < doc.blocks.length && doc.blocks[bi].kind === 'qr') run.push(doc.blocks[bi++]);
        bi--;
        const size = 96, colW = 200; ensure(size + 40); y -= 6; const top = y;
        let col = 0;
        for (const q of run) {
          const bytes = q.png && q.png.length < 40_000 ? Uint8Array.from(atob(q.png), c => c.charCodeAt(0)) : null;
          if (!bytes) continue;
          const img = await pdf.embedPng(bytes); const x = M + col * colW;
          page.drawImage(img, { x, y: top - size, width: size, height: size });
          let cy = top - size - 11;
          for (const l of wrap(q.text, reg, 8.5, colW - 10)) { page.drawText(clean(l), { x, y: cy, size: 8.5, font: reg, color: ink }); cy -= 10; }
          col++;
        }
        y = top - size - 34; break;
      }
      case 'h': {
        ensure(44); y -= 14; para(b.text.toUpperCase(), 11.5, bold, ink, 0, 0);
        y -= 4; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1.5, color: green }); y -= 6; break;
      }
      case 'sub': {
        ensure(30); y -= 6; page.drawRectangle({ x: M, y: y - 13, width: 3, height: 12, color: green });
        for (const l of wrap(b.text, bold, 11, CW - 10)) { ensure(14); y -= 14; text(l, M + 9, 11, bold, ink); }
        y -= 3; break;
      }
      case 'plan': {
        // The foundation drawing with the rep's marks (Nathan 2026-12-04), after the solutions.
        const map = cleanPlan(b.map);
        if (!map) break;
        if (b.text) para(b.text, 8.5, reg, muted);
        const h = 260; ensure(h + 10); y -= 4;
        page.drawRectangle({ x: M, y: y - h, width: CW, height: h, borderColor: rgb(0.85, 0.85, 0.85), borderWidth: 0.75 });
        drawPlan(page, map, { x: M, y: y - h, w: CW, h }, reg, bold, true);
        y -= h + 8;
        for (const l of legendLines(map, false)) para(l.text, 9, l.bold ? bold : reg, ink, 4, 0);
        y -= 4; break;
      }
      case 'photo': {
        // Past-work photos the rep picked for this item (Nathan 2026-12-10), two per row, caption under each.
        const ps = cleanBlockPhotos(b.photos).filter(p => photos.has(p.path)).slice(0, 4);
        const imgs = [];
        for (const p of ps) { try { imgs.push({ img: p.path.endsWith('.png') ? await pdf.embedPng(photos.get(p.path)!) : await pdf.embedJpg(photos.get(p.path)!), caption: p.caption }); } catch { /* skip */ } }
        if (!imgs.length) break;
        const GAP = 10, cellW = (CW - 14 - GAP) / 2, cellH = Math.round(cellW * 0.62), x0 = M + 14;
        for (let i = 0; i < imgs.length; i += 2) {
          ensure(cellH + 26); y -= 4;
          for (const [j, it] of imgs.slice(i, i + 2).entries()) {
            const s = Math.min(cellW / it.img.width, cellH / it.img.height), w = it.img.width * s, h = it.img.height * s, x = x0 + j * (cellW + GAP);
            page.drawImage(it.img, { x: x + (cellW - w) / 2, y: y - cellH + (cellH - h) / 2, width: w, height: h });
            let cap = clean(it.caption), sz = 8;
            while (cap.length > 4 && reg.widthOfTextAtSize(cap, sz) > cellW) cap = cap.replace(/\.\.\.$/, '').slice(0, -1).trimEnd() + '...';
            if (cap) page.drawText(cap, { x: x + cellW / 2 - reg.widthOfTextAtSize(cap, sz) / 2, y: y - cellH - 10, size: sz, font: reg, color: muted });
          }
          y -= cellH + 18;
        }
        break;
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
            it.lines.forEach((l, k) => page.drawText(clean(l), { x, y: y - cellH - 14 - k * 12, size: 9.5, font: reg, color: ink }));
          }
          y -= tall - 6;
        }
        break;
      }
      case 'p': para(b.text, 10); break;
      case 'small': para(b.text, 8.5, reg, muted); break;
      case 'li': {
        const lines = wrap(b.text, reg, 10, CW - 14);
        lines.forEach((l, i) => { ensure(13); y -= 13; if (i === 0) text('\u2022', M + 2, 10); text(l, M + 14, 10); });
        y -= 3; break;
      }
      case 'row': {
        ensure(18); y -= b.bold ? 19 : 15; const f = b.bold ? bold : reg, size = b.bold ? 12 : 10, r = clean(b.right ?? '');
        const rx = M + CW * 0.3;
        if (b.bold) page.drawRectangle({ x: rx - 8, y: y - 6, width: W - M - rx + 12, height: 20, color: greenTint, borderColor: green, borderWidth: 0.75 });
        text(b.text, rx, size, f); page.drawText(r, { x: W - M - f.widthOfTextAtSize(r, size) - (b.bold ? 2 : 0), y, size, font: f, color: ink });
        break;
      }
    }
  }

  // Virginia contract: what the customer acknowledges by signing, then the right to cancel in 10 point bold right above the signature.
  const beforeSignature = () => {
    if (!doc.contract) return;
    ensure(330); y -= 16; para('ACKNOWLEDGMENTS', 11.5, bold, ink, 0, 4);
    for (const t of [ACK.statement, ACK.cancel]) para(`${sigs ? '[X] ' : ''}${t}`, 10);
    if (!sigs) { y -= 16; page.drawText('Customer initials: ____________', { x: M, y, size: 10, font: bold, color: ink }); y -= 4; }
    para(`Contract with ${doc.company.legal}, ${doc.company.address}.${sigs && signedAt ? ` Date of transaction: ${new Date(signedAt).toLocaleDateString('en-US', { timeZone: 'America/New_York', dateStyle: 'long' })}.` : ''}`, 10);
    y -= 4; para(RIGHT_TO_CANCEL.title, 11, bold, ink, 0, 0); para(RIGHT_TO_CANCEL.text, 11, bold);
  };
  if (!sigs || !signedAt) {
    // Unsigned copy: blank lines to sign on. Agents often have the seller sign this PDF in their own tool
    // (Authentisign, DocuSign) and email it back, so nothing on it may say "not signed" (Nathan 2026-12-23).
    ensure(170); y -= 16; para('ACCEPTANCE', 11.5, bold, ink, 0, 0);
    y -= 4; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1.5, color: green }); y -= 14;
    para(`To accept, sign and date below and return this proposal to us, or use the "Review and sign" link if we emailed you one. Prepared by ${names.rep}. Questions? Call us at ${doc.company.phone}.`, 10);
    beforeSignature();
    const sigW = (CW - 20) * 0.68, dateW = (CW - 20) * 0.32;
    for (const [label, x, w, dy] of [['Customer signature', M, sigW, 34], ['Date', M + sigW + 20, dateW, 34], ['Printed name', M, sigW, 78]] as const) {
      page.drawLine({ start: { x, y: y - dy }, end: { x: x + w, y: y - dy }, thickness: 0.75, color: muted });
      page.drawText(label, { x, y: y - dy - 11, size: 8.5, font: reg, color: muted });
    }
    y -= 94;
  } else {
    // Signatures
    ensure(170); y -= 16; para('ACCEPTANCE', 11.5, bold, ink, 0, 0);
    y -= 4; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1.5, color: green }); y -= 10;
    beforeSignature(); y -= 6;
    const when = new Date(signedAt).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'long', timeStyle: 'short' }) + ' ET';
    const boxW = (CW - 20) / 2, boxH = 70, top = y;
    for (const [i, [label, png, name]] of ([['Customer (printed name)', sigs.customer, names.customer], ['Talent representative', sigs.rep, names.rep]] as const).entries()) {
      const x = M + i * (boxW + 20);
      if (png) {
        const img = await pdf.embedPng(png); const scale = Math.min(boxW / img.width, boxH / img.height);
        page.drawImage(img, { x, y: top - boxH, width: img.width * scale, height: img.height * scale });
      } else page.drawText('Prepared and sent for e-signature', { x, y: top - boxH + 8, size: 9, font: reg, color: muted });
      page.drawLine({ start: { x, y: top - boxH - 4 }, end: { x: x + boxW, y: top - boxH - 4 }, thickness: 0.75, color: muted });
      page.drawText(clean(`${label}: ${name}`), { x, y: top - boxH - 17, size: 10.5, font: bold, color: ink });
      if (png || i === 0) page.drawText(clean(`Signed ${when}${!sigs.rep ? ' (online)' : ''}`), { x, y: top - boxH - 29, size: 8.5, font: reg, color: muted });
    }
    y = top - boxH - 40;
  }
  if (doc.contract) for (const copy of ['Customer copy 1 of 2', 'Customer copy 2 of 2']) {
    page = pdf.addPage([W, H]); topBar(page); y = H - M - 20;
    para('NOTICE OF CANCELLATION', 16, bold, ink, 0, 2); para(`${copy}. ${doc.brand} proposal #${number}.`, 9, reg, muted, 0, 10);
    for (const t of noticeOfCancellation(doc.company.legal, doc.company.address, sigs && signedAt ? new Date(signedAt) : null)) para(t, 11, bold, ink, 0, 9);
    if (!sigs) para('Signing on paper? The date of transaction is the day you sign. The last day to cancel is the third business day after it.', 9, reg, muted);
    y -= 40;
    for (const [label, x, w] of [['(Date)', M, 150], ["(Buyer's signature)", M + 180, CW - 180]] as const) {
      page.drawLine({ start: { x, y }, end: { x: x + w, y }, thickness: 0.75, color: muted }); page.drawText(label, { x, y: y - 12, size: 9, font: reg, color: muted });
    }
  }
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: M, y: 40 }, end: { x: W - M, y: 40 }, thickness: 0.75, color: green });
    p.drawText(clean(`${doc.brand} | Proposal #${number} | Page ${i + 1} of ${pages.length}`), { x: M, y: 28, size: 8, font: reg, color: muted });
  });
  return await pdf.save();
}

/** The state's Statement of Consumer Protections, unaltered, at the end of the contract. It comes from the app's own site, or the state's,
 *  and must be the exact file. Without it the contract isn't complete, so this fails the save instead of leaving it out. */
let statementPdf: Uint8Array | null = null;
async function withStatement(pdfBytes: Uint8Array, doc: Doc): Promise<Uint8Array> {
  if (!doc.contract) return pdfBytes;
  for (const u of statementPdf ? [] : [`${appUrl()}/${STATEMENT.file}`, STATEMENT.source]) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(10_000) }), b = new Uint8Array(await r.arrayBuffer());
      if (r.ok && await sha256(b) === STATEMENT.sha256) { statementPdf = b; break; }
    } catch { /* try the next */ }
  }
  if (!statementPdf) throw new Error("Virginia's consumer protection sheet could not be attached. Try again in a minute.");
  const pdf = await PDFDocument.load(pdfBytes), src = await PDFDocument.load(statementPdf);
  for (const pg of await pdf.copyPages(src, src.getPageIndices())) pdf.addPage(pg);
  return await pdf.save();
}

// ---------- helpers ----------
const pngBytes = (dataUrl: string) => {
  const m = /^data:image\/png;base64,(.+)$/.exec(dataUrl ?? '');
  if (!m) throw new Error('Signature image is missing.');
  return Uint8Array.from(atob(m[1]), c => c.charCodeAt(0));
};
const b64 = (bytes: Uint8Array) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const sha256 = async (bytes: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

// Email goes out through Microsoft 365 as office@talenttermite.com (Microsoft Graph, app-only).
// Secrets: MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, MAIL_FROM (office@talenttermite.com).
// The Azure app is limited in Exchange to sending as that one mailbox. Sent mail lands in its Sent Items.
type Mail = { to: string[]; subject: string; html: string; attachments: { filename: string; content: string }[]; fromName: string };
let graphToken: { value: string; exp: number } | null = null;
async function msToken() {
  if (graphToken && graphToken.exp > Date.now() + 60_000) return graphToken.value;
  const tenant = Deno.env.get('MS_TENANT_ID'), id = Deno.env.get('MS_CLIENT_ID'), secret = Deno.env.get('MS_CLIENT_SECRET');
  if (!tenant || !id || !secret) return null;
  const r = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: secret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`Microsoft sign-in failed: ${String(d.error_description ?? d.error ?? r.status).slice(0, 160)}`);
  graphToken = { value: d.access_token, exp: Date.now() + Number(d.expires_in ?? 3000) * 1000 };
  return graphToken.value;
}
async function sendEmail(m: Mail) {
  const from = Deno.env.get('MAIL_FROM');
  let token: string | null;
  try { token = await msToken(); } catch (e) { return { ok: false, note: (e as Error).message, response: '' }; }
  if (!token || !from) return { ok: false, note: 'Email is not set up yet.' };
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(from)}/sendMail`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      saveToSentItems: true,
      message: {
        subject: m.subject, body: { contentType: 'HTML', content: m.html },
        toRecipients: m.to.map(address => ({ emailAddress: { address } })),
        attachments: m.attachments.map(a => ({ '@odata.type': '#microsoft.graph.fileAttachment', name: a.filename, contentType: 'application/pdf', contentBytes: a.content })),
      },
    }),
  });
  const body = await r.text();
  return r.ok ? { ok: true, note: undefined, response: body || 'accepted' } : { ok: false, note: `Email failed (${r.status}).`, response: body.slice(0, 500) };
}

// Nathan 2026-11-24: card customers are sent to their FieldRoutes customer portal to enter the card.
async function portalUrl(db: Db): Promise<string | null> {
  const { data } = await db.from('app_settings').select('value').eq('key', 'customer_portal').maybeSingle();
  const u = (data?.value as { url?: unknown } | undefined)?.url;
  return typeof u === 'string' && /^https:\/\//.test(u) ? u : null;
}

// Nathan 2026-11-24: customers don't know their portal login. First time: "Get Login Info" texts a reset code,
// then they set a password using the account number from that text and the code. (Their portal account number
// is not always the FieldRoutes customer ID we have, so we don't print one.)
const forgotUrl = (portal: string) => { try { return new URL('/forgotPassword', portal).toString(); } catch { return portal; } };

async function emailCustomer(to: string, firstName: string, brand: string, phone: string, number: number, pdf: Uint8Array, cardPortal: string | null | false) {
  const card = cardPortal === false ? '' : cardPortal
    ? `<p><strong>Next step: add your card.</strong> We never see or store your card number. It goes into your secure customer portal:</p>
<ol><li>Open <a href="${esc(forgotUrl(cardPortal))}">your customer portal's Get Login Info page</a>.</li>
<li>Enter the mobile number on your account. We'll text you a reset code.</li>
<li>On the reset page, enter your account number (it is in that same text), the code, and a new password.</li>
<li>Sign in at <a href="${esc(cardPortal)}">${esc(cardPortal)}</a> and add your card under billing.</li></ol>
<p>Already have a login? Just sign in. Prefer the phone? Call us at ${esc(phone)}.</p>`
    : `<p><strong>Next step: your card.</strong> Our office will call you to add your card securely, or you can add it in your customer portal.</p>`;
  const e = await sendEmail({
    to: [to], fromName: brand, subject: `Your signed ${brand} proposal (#${number})`,
    html: `<p>Hi ${esc(firstName || 'there')},</p><p>Thank you for choosing ${esc(brand)}. Your signed proposal is attached.</p>` + card +
      `<p>Our office will contact you to schedule. Questions? Call us at ${esc(phone)}.</p><p>${esc(brand)}</p>`,
    attachments: [{ filename: `${brand.replace(/\s+/g, '-')}-proposal-${number}.pdf`, content: b64(pdf) }],
  });
  return e.ok ? e : { ...e, note: e.note === 'Email is not set up yet.' ? 'Customer email is not set up yet. The office has the signed PDF.' : `${e.note} The office has the signed PDF.` };
}

// ---------- Bill of materials ----------
// Nathan 2026-11-24: the materials list goes to Lindsey and the office. Override with secret BOM_EMAIL_TO (comma list).
const bomRecipients = () => (Deno.env.get('BOM_EMAIL_TO') || 'lindsey@talenttermite.com,office@talenttermite.com')
  .split(',').map(x => x.trim()).filter(Boolean);

async function makeBom(db: Db, lines: Record<string, unknown>[]): Promise<Bom> {
  const sold = lines.map(l => ({ price_item_id: (l.price_item_id as string | null) ?? null, name: String(l.name ?? ''), qty: Number(l.qty ?? 0) }));
  const ids = [...new Set(sold.map(l => l.price_item_id).filter((x): x is string => !!x))];
  const { data } = ids.length
    ? await db.from('price_item_recipe').select('price_item_id, material_id, qty_per_unit, fixed_qty, draft, material:materials(name, unit, unit_cost, supplier, sort_order, active)').in('price_item_id', ids).throwOnError()
    : { data: [] };
  const recipes = ((data ?? []) as unknown as (Recipe & { material: Recipe['material'] & { active: boolean } })[]).filter(r => r.material?.active !== false);
  return buildBom(sold, recipes);
}

async function renderBomPdf(bom: Bom, doc: Doc, number: number, repName: string, crew: CrewMap | null = null) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Materials list, proposal #${number}`);
  const reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 612, H = 792, M = 40;
  const ink = rgb(0.1, 0.1, 0.1), muted = rgb(0.4, 0.4, 0.4), warn = rgb(0.7, 0.3, 0.0);
  let page = pdf.addPage([W, H]); let y = H - M;
  const t = (s: string, x: number, size = 9, f = reg, color = ink) => page.drawText(clean(s), { x, y, size, font: f, color });
  const next = (h: number) => { y -= h; if (y < M + 20) { page = pdf.addPage([W, H]); y = H - M - h; } };
  next(16); t(`Materials list - proposal #${number}`, M, 15, bold);
  next(14); t(`${doc.brand} - ${doc.customerLines.slice(0, 2).join(' - ')}`, M, 9.5, reg, muted);
  next(12); t(`Sold by ${repName} - ${doc.date}`, M, 9.5, reg, muted);
  if (bom.has_draft) { next(14); t('DRAFT quantities: some recipes are not confirmed yet. Check before ordering.', M, 9.5, bold, warn); }
  const cols = [M, M + 40, M + 80, M + 380, M + 420];
  next(20); ['Order', 'Unit', 'Material', 'Need', 'For'].forEach((h, i) => t(h, cols[i], 9, bold));
  page.drawLine({ start: { x: M, y: y - 3 }, end: { x: W - M, y: y - 3 }, thickness: 0.5, color: muted });
  for (const r of bom.rows) {
    next(14);
    t(String(r.order), cols[0], 10, bold); t(r.unit, cols[1]); t(r.material.slice(0, 66), cols[2], 8.5);
    t(String(r.need), cols[3], 9, reg, muted); t(r.for_items.map(n => n.replace(/\s*\(.*\)$/, '')).join(', ').slice(0, 30), cols[4], 8, reg, muted);
  }
  if (!bom.rows.length) { next(14); t('No materials are set up for the items on this job.', M); }
  if (bom.no_recipe.length) {
    next(22); t('No materials set up for:', M, 9, bold);
    for (const n of bom.no_recipe) { next(12); t(`- ${n}`, M + 8, 9, reg, muted); }
  }
  // No dollar figures: this PDF goes to the office and FieldRoutes (costs are admin-only).
  if (crew) drawCrewMap(pdf.addPage([W, H]), crew, reg, bold, number, doc);
  return await pdf.save();
}

/** Draws the outlines (with wall lengths when asked) and the numbered marks into a box on the page. */
function drawPlan(page: PDFPage, map: CrewMap, box: { x: number; y: number; w: number; h: number }, reg: PDFFont, bold: PDFFont, lengths: boolean) {
  const muted = rgb(0.45, 0.45, 0.45), f = fitter(map, box);
  // Light grid behind the drawing and a scale bar, bottom-left (Nathan 2026-12-04).
  {
    const tl = f.toFt({ x: box.x, y: box.y + box.h }), br = f.toFt({ x: box.x + box.w, y: box.y });
    const step = gridStep(Math.max(br.x - tl.x, br.y - tl.y)), gc = rgb(0.91, 0.92, 0.94);
    for (let gx = Math.ceil(tl.x / step) * step; gx <= br.x; gx += step) { const x = f.at({ x: gx, y: 0 }).x; page.drawLine({ start: { x, y: box.y }, end: { x, y: box.y + box.h }, thickness: 0.4, color: gc }); }
    for (let gy = Math.ceil(tl.y / step) * step; gy <= br.y; gy += step) { const y = f.at({ x: 0, y: gy }).y; page.drawLine({ start: { x: box.x, y }, end: { x: box.x + box.w, y }, thickness: 0.4, color: gc }); }
    const bar = step * (step <= 2 ? 5 : 2), len = bar * f.scale, x0 = box.x + 8, y0 = box.y + 10, sc = rgb(0.42, 0.45, 0.5);
    page.drawLine({ start: { x: x0, y: y0 }, end: { x: x0 + len, y: y0 }, thickness: 1, color: sc });
    page.drawLine({ start: { x: x0, y: y0 - 3 }, end: { x: x0, y: y0 + 3 }, thickness: 1, color: sc });
    page.drawLine({ start: { x: x0 + len, y: y0 - 3 }, end: { x: x0 + len, y: y0 + 3 }, thickness: 1, color: sc });
    page.drawText(`${bar} ft  (grid ${step} ft)`, { x: x0 + len + 4, y: y0 - 2.5, size: 7, font: reg, color: sc });
  }
  // Exterior dimensions on every wall, just outside the shape (Nathan 2026-12-04), kept off each other and off the
  // building names (Nathan 2026-12-21). Placed in feet with sizes in feet (points / scale), then drawn in points.
  const ptFt = 1 / f.scale, lenSize = 7.5;
  const nameBoxes = map.sections.filter(s => s.label && s.pts.length > 2).map(s => {
    const cx = s.pts.reduce((t, p) => t + p.x, 0) / s.pts.length, cy = s.pts.reduce((t, p) => t + p.y, 0) / s.pts.length;
    const w = reg.widthOfTextAtSize(clean(s.label!).slice(0, 30), 8) * ptFt, h = 8 * ptFt;
    return { x: cx - w / 2, y: cy - h, w, h: h * 1.4 };
  });
  const dims = lengths ? placeLabels(map.sections.map(s => ({ pts: s.pts, size: lenSize })),
    t => ({ w: reg.widthOfTextAtSize(clean(t), lenSize) * ptFt, h: lenSize * ptFt }), 3 / lenSize, nameBoxes) : [];
  for (const [si, s] of map.sections.entries()) {
    const pts = s.pts.map(f.at), col = s.extra ? rgb(0.75, 0.54, 0.24) : rgb(0.17, 0.18, 0.2);
    for (let i = 0; i + 1 < pts.length; i++) page.drawLine({ start: pts[i], end: pts[i + 1], thickness: s.extra ? 1 : 1.8, color: col });
    for (const l of dims[si] ?? []) {
      const t = clean(l.text), c = f.at(l), w = reg.widthOfTextAtSize(t, lenSize);
      if (l.leader) page.drawLine({ start: f.at({ x: l.leader.x1, y: l.leader.y1 }), end: f.at({ x: l.leader.x2, y: l.leader.y2 }), thickness: 0.4, color: muted });
      page.drawText(t, { x: c.x - w / 2, y: c.y - lenSize * 0.35, size: lenSize, font: reg, color: s.extra ? muted : rgb(0.17, 0.18, 0.2) });
    }
    if (s.label && pts.length > 2) {
      const cx = pts.reduce((t, p) => t + p.x, 0) / pts.length, cy = pts.reduce((t, p) => t + p.y, 0) / pts.length;
      const l = clean(s.label).slice(0, 30);
      page.drawText(l, { x: cx - reg.widthOfTextAtSize(l, 8) / 2, y: cy, size: 8, font: reg, color: muted });
    }
  }
  // Boxes under everything else: hatched Inaccessible areas, filled outside details (pool, deck...) with their name
  for (const m of map.marks.filter(k => k.shape === 'area' && k.pts.length >= 2)) {
    const a = f.at(m.pts[0]), b = f.at(m.pts[1]), x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
    const out = BOX_FILL[m.kind];
    if (out) {
      const fc = rgbOf(out.fill), sc = rgbOf(m.color);
      page.drawRectangle({ x, y, width: w, height: h, color: rgb(fc.r, fc.g, fc.b), borderColor: rgb(sc.r, sc.g, sc.b), borderWidth: 0.8 });
      const t = clean(out.label.replace(/ \/.*$/, '')), sz = Math.min(8, Math.max(5, h * 0.4));
      if (w > reg.widthOfTextAtSize(t, sz) + 2) page.drawText(t, { x: x + w / 2 - reg.widthOfTextAtSize(t, sz) / 2, y: y + h / 2 - sz * 0.35, size: sz, font: reg, color: rgb(0.2, 0.2, 0.2) });
      continue;
    }
    page.drawRectangle({ x, y, width: w, height: h, color: rgb(0.95, 0.95, 0.95), borderColor: rgb(0.42, 0.45, 0.5), borderWidth: 0.8, borderDashArray: [3, 2] });
    for (let d = -h; d < w; d += 6) {
      const x1 = x + Math.max(d, 0), y1 = y + Math.max(-d, 0), len = Math.min(w - Math.max(d, 0), h - Math.max(-d, 0));
      if (len > 0) page.drawLine({ start: { x: x1, y: y1 }, end: { x: x1 + len, y: y1 + len }, thickness: 0.4, color: rgb(0.6, 0.62, 0.66) });
    }
    if (w > 60 && h > 12) { const t = 'Inaccessible'; page.drawText(t, { x: x + w / 2 - reg.widthOfTextAtSize(t, 7.5) / 2, y: y + h / 2 - 2.6, size: 7.5, font: reg, color: rgb(0.25, 0.25, 0.28) }); }
  }
  const pinsAndLines = map.marks.filter(k => k.shape !== 'area' && k.shape !== 'text'), crowd = crowdedLines(pinsAndLines.map(k => ({ kind: k.kind, pts: k.shape === 'line' ? k.pts : [] })));
  for (const [mi, m] of pinsAndLines.entries()) {
    const c = rgbOf(m.color), col = rgb(c.r, c.g, c.b), pts = m.pts.map(f.at), p = pts[0], solid = m.kind === 'beam' || m.kind === 'joist';
    const white = rgb(1, 1, 1), num = () => { if (m.n) page.drawText(String(m.n), { x: p.x + 7, y: p.y + 5, size: 8.5, font: bold, color: col }); };
    const inCircle = (q: { x: number; y: number }, t: string, size: number, rr: number) => {
      page.drawCircle({ x: q.x, y: q.y, size: rr, color: col, borderColor: white, borderWidth: 1 });
      if (t) page.drawText(t, { x: q.x - bold.widthOfTextAtSize(t, size) / 2, y: q.y - size * 0.35, size, font: bold, color: white });
    };
    for (let i = 0; i + 1 < pts.length; i++) page.drawLine({ start: pts[i], end: pts[i + 1], thickness: m.kind === 'beam' ? 4 : m.kind === 'joist' ? 2.2 : m.kind === 'damaged_lumber' ? 3.5 : 2.5, color: col, ...(solid ? {} : { dashArray: [6, 3] }) });
    // Icon size the rep picked (Nathan 2026-12-22: icons can be made bigger or smaller); lines keep their width.
    const sc = m.shape !== 'line' && m.scale && m.scale !== 1 ? m.scale : 0;
    if (sc) page.pushOperators(pushGraphicsState(), concatTransformationMatrix(sc, 0, 0, sc, p.x * (1 - sc), p.y * (1 - sc)));
    try {
      if (m.shape === 'line') {
        // Joists: J in a circle at the middle of the line (Nathan 2026-12-11); older single-point joists: the J circle on the point.
        // Side-by-side rows (Repeat): one letter per bunch, no start dots (Nathan 2026-12-21).
        const cr = crowd[mi] ?? { crowded: false, letter: true };
        if (m.letter) { if (cr.letter) inCircle(pts.length > 1 ? f.at(lineMid(m.pts)) : p, clean(m.letter), 7.5, 7); }
        else if (!cr.crowded) page.drawCircle({ x: p.x, y: p.y, size: 3, color: col });
        num(); // numbered lines (damaged lumber, Tyler 2026-12-14) show their number by the start
        continue;
      }
      if (m.shape === 'square') {
        page.drawRectangle({ x: p.x - 5, y: p.y - 5, width: 10, height: 10, color: rgb(1, 1, 1), borderColor: col, borderWidth: 1 });
        page.drawRectangle({ x: p.x - 2.8, y: p.y - 2.8, width: 5.6, height: 5.6, color: col });
        continue;
      }
      if (m.shape === 'x') {
        page.drawLine({ start: { x: p.x - 5, y: p.y - 5 }, end: { x: p.x + 5, y: p.y + 5 }, thickness: 2.6, color: col });
        page.drawLine({ start: { x: p.x - 5, y: p.y + 5 }, end: { x: p.x + 5, y: p.y - 5 }, thickness: 2.6, color: col });
        num(); continue;
      }
      // Crawl space door: big bold "Z" (Nathan 2026-12-11); Other access: the same Z at icon size. T termite and S Sentricon: bold letters.
      if (m.shape === 'z' || m.shape === 'glyph') {
        const t = m.shape === 'z' ? 'Z' : clean(m.letter ?? '') || '?', zs = m.shape === 'z' && m.kind === 'door' ? 22 : 15, zw = bold.widthOfTextAtSize(t, zs);
        page.drawRectangle({ x: p.x - zw / 2 - 1, y: p.y - zs * 0.42, width: zw + 2, height: zs * 0.84, color: white, opacity: 0.85 });
        page.drawText(t, { x: p.x - zw / 2, y: p.y - zs * 0.36, size: zs, font: bold, color: col });
        num(); continue;
      }
      if (m.shape === 'burst') { // TD in a red jagged circle
        const path = Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2, rr = i % 2 ? 9 : 11.5; return `${i ? 'L' : 'M'}${(rr * Math.cos(a)).toFixed(2)} ${(rr * Math.sin(a)).toFixed(2)}`; }).join(' ') + ' Z';
        page.drawSvgPath(path, { x: p.x, y: p.y, color: col, borderColor: white, borderWidth: 0.8 });
        const t = clean(m.letter ?? 'TD'); page.drawText(t, { x: p.x - bold.widthOfTextAtSize(t, 7.5) / 2, y: p.y - 2.6, size: 7.5, font: bold, color: white });
        if (m.n) page.drawText(String(m.n), { x: p.x + 11, y: p.y + 7, size: 8.5, font: bold, color: col });
        continue;
      }
      if (m.shape === 'vent') { // vent cover (Nathan 2026-12-14): a louvered grille
        page.drawRectangle({ x: p.x - 8, y: p.y - 5.5, width: 16, height: 11, color: white, borderColor: col, borderWidth: 1.4 });
        for (const dy of [-3, 0, 3]) page.drawLine({ start: { x: p.x - 5.5, y: p.y + dy }, end: { x: p.x + 5.5, y: p.y + dy }, thickness: 1.2, color: col });
        continue;
      }
      if (m.shape === 'hammer') { // repair
        page.drawCircle({ x: p.x, y: p.y, size: 9, color: white, borderColor: col, borderWidth: 1 });
        page.drawLine({ start: { x: p.x - 4, y: p.y - 5 }, end: { x: p.x + 2, y: p.y + 3 }, thickness: 2.2, color: col });
        page.drawLine({ start: { x: p.x - 1.5, y: p.y + 6.5 }, end: { x: p.x + 6.5, y: p.y + 0.5 }, thickness: 4, color: col });
        if (m.n) page.drawText(String(m.n), { x: p.x + 10, y: p.y + 6, size: 8.5, font: bold, color: col });
        continue;
      }
      if (m.shape === 'tree') {
        page.drawCircle({ x: p.x, y: p.y, size: 11, color: rgb(0.85, 0.98, 0.62), opacity: 0.6, borderColor: col, borderWidth: 0.8, borderDashArray: [2, 1.5] });
        page.drawCircle({ x: p.x, y: p.y, size: 2, color: col });
        continue;
      }
      // Circle with its letter (W standing water, D dehu...) or number; a numbered one with a letter has the number beside it.
      const t = clean(m.letter ?? '') || (m.n ? String(m.n) : '');
      inCircle(p, t, 8.5, 8);
      if (m.letter) num();
    } finally { if (sc) page.pushOperators(popGraphicsState()); }
  }
  // Text the rep typed on the drawing (Nathan 2026-12-04), on top, at its size, with a white backing so walls don't cut through it.
  for (const m of map.marks.filter(k => k.shape === 'text')) {
    const size = Math.min(Math.max((m.size ?? 1.5) * f.scale, 5), 40), p = f.at(m.pts[0]);
    textLines(m.note).forEach((line, i) => {
      const t = clean(line); if (!t) return;
      const y = p.y - i * size * 1.2, w = bold.widthOfTextAtSize(t, size);
      page.drawRectangle({ x: p.x - 1, y: y - size * 0.22, width: w + 2, height: size * 1.0, color: rgb(1, 1, 1), opacity: 0.85 });
      page.drawText(t, { x: p.x, y, size, font: bold, color: rgb(0.07, 0.09, 0.15) });
    });
  }
}

/** Legend lines: numbered findings/notes, then the product counts. The rep's notes show on the customer's copy too
 *  (Nathan 2026-12-04); the crew copy also names the section. Typed text is on the drawing itself, not the legend. */
function legendLines(map: CrewMap, crew: boolean) {
  const lines: { text: string; color: string; bold?: boolean }[] = [];
  for (const m of map.marks) if (m.n) lines.push({ text: `${m.n}. ${m.label}${crew && m.section ? ` (${m.section})` : ''}${m.note ? ` - ${m.note}` : ''}`, color: m.color });
  for (const m of map.marks) if (!m.n && m.note && m.shape !== 'text') lines.push({ text: `${m.label}: ${m.note}`, color: m.color });
  if (map.counts?.length) lines.push({ text: `On this drawing: ${map.counts.join(', ')}`, color: '', bold: true });
  return lines;
}

/** Crew map page: outline of each section, the rep's numbered marks, and a legend with notes (Nathan 2026-12-04). */
function drawCrewMap(page: PDFPage, map: CrewMap, reg: PDFFont, bold: PDFFont, number: number, doc: Doc) {
  const W = 612, H = 792, M = 40, ink = rgb(0.1, 0.1, 0.1), muted = rgb(0.45, 0.45, 0.45);
  page.drawText(clean(`Crew map - proposal #${number}`), { x: M, y: H - M - 14, size: 15, font: bold, color: ink });
  page.drawText(clean(`${doc.customerLines.slice(0, 2).join(' - ')}. Marked by the rep: look here first.`), { x: M, y: H - M - 30, size: 9.5, font: reg, color: muted });
  const legend = legendLines(map, true);
  const legendH = Math.min(14 * legend.length + 24 + (map.joists ? 16 : 0), 316);
  const box = { x: M, y: M + legendH + 10, w: W - 2 * M, h: H - 2 * M - 50 - legendH - 10 };
  page.drawRectangle({ x: box.x, y: box.y, width: box.w, height: box.h, borderColor: rgb(0.8, 0.8, 0.8), borderWidth: 0.75 });
  drawPlan(page, map, box, reg, bold, true);
  let y = M + legendH - 4;
  page.drawText('Legend', { x: M, y, size: 10, font: bold, color: ink });
  if (map.joists) { y -= 15; page.drawText(clean(`Joists total: ${map.joists}`).slice(0, 110), { x: M, y, size: 9.5, font: bold, color: ink }); }
  for (const l of legend) {
    y -= 14; if (y < M - 4) break;
    if (l.color) { const c = rgbOf(l.color); page.drawCircle({ x: M + 6, y: y + 3, size: 5, color: rgb(c.r, c.g, c.b) }); }
    page.drawText(clean(l.text).slice(0, 110), { x: l.color ? M + 16 : M, y, size: 9, font: l.bold ? bold : reg, color: ink });
  }
}

/** Educational content the rep ticked (Nathan 2026-12-04): a cover page listing it, then each PDF's pages or each
 *  picture on its own page. Never fails the proposal: anything that can't be read is left out. */
async function withEducation(db: Db, pdfBytes: Uint8Array, brand: string, ids?: string[]): Promise<Uint8Array> {
  const want = (ids ?? []).filter(x => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 20);
  if (!want.length) return pdfBytes;
  try {
    const { data: rows } = await db.from('edu_content').select('id, title, source, file_path, kind').in('id', want).eq('active', true);
    const items = want.map(id => (rows ?? []).find(r => r.id === id)).filter(Boolean) as { id: string; title: string; source: string; file_path: string; kind: string }[];
    if (!items.length) return pdfBytes;
    const pdf = await PDFDocument.load(pdfBytes);
    const reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const W = 612, H = 792, M = 50, ink = rgb(0.17, 0.18, 0.2), muted = rgb(0.45, 0.45, 0.45);
    const cover = pdf.addPage([W, H]);
    let y = H - 80;
    cover.drawText('Educational Resources', { x: M, y, size: 18, font: bold, color: ink }); y -= 22;
    cover.drawText(clean(`Attached by ${brand} to explain the recommended work. Each comes from the source shown.`).slice(0, 110), { x: M, y, size: 9.5, font: reg, color: muted }); y -= 26;
    const added: string[] = [];
    for (const it of items) {
      try {
        const { data: blob } = await db.storage.from('education').download(it.file_path);
        if (!blob) continue;
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (it.kind === 'pdf') {
          const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
          const pages = await pdf.copyPages(src, src.getPageIndices().slice(0, 30));
          pages.forEach(pg => pdf.addPage(pg));
        } else {
          const img = /\.png$/i.test(it.file_path) ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
          const page = pdf.addPage([W, H]);
          page.drawText(clean(it.title).slice(0, 80), { x: M, y: H - 60, size: 13, font: bold, color: ink });
          if (it.source) page.drawText(clean(`Source: ${it.source}`).slice(0, 100), { x: M, y: H - 76, size: 9, font: reg, color: muted });
          const bw = W - 2 * M, bh = H - 140, sc = Math.min(bw / img.width, bh / img.height, 1.5);
          page.drawImage(img, { x: M + (bw - img.width * sc) / 2, y: H - 90 - img.height * sc, width: img.width * sc, height: img.height * sc });
        }
        added.push(`${clean(it.title)}${it.source ? ` (${clean(it.source)})` : ''}`);
      } catch { /* unreadable file: leave it out */ }
    }
    if (!added.length) return pdfBytes;
    for (const [i, t] of added.entries()) { cover.drawText(`${i + 1}. ${t}`.slice(0, 105), { x: M, y, size: 10.5, font: reg, color: ink }); y -= 16; }
    return await pdf.save();
  } catch { return pdfBytes; }
}

// ---------- FieldRoutes write-back ----------
// Keys live only in Supabase secrets FR_SUBDOMAIN, FR_AUTH_KEY, FR_AUTH_TOKEN. Every call is logged to fr_sync_log.
type Db = ReturnType<typeof createClient>;
const frBase = () => { const s = Deno.env.get('FR_SUBDOMAIN'); return s ? `https://${s}.fieldroutes.com/api` : null; };
const frAuth = () => ({ authenticationKey: Deno.env.get('FR_AUTH_KEY') ?? '', authenticationToken: Deno.env.get('FR_AUTH_TOKEN') ?? '' });

async function frCall(db: Db, proposalId: string, action: string, path: string, body: FormData | URLSearchParams, logParams: Record<string, unknown>) {
  let r = await fetch(`${frBase()}/${path}`, { method: 'POST', body });
  // FieldRoutes sometimes answers 502/503/504 from its gateway; one retry after a short pause (Nathan's test 2026-11-24).
  if ([502, 503, 504].includes(r.status)) { await new Promise(ok => setTimeout(ok, 2000)); r = await fetch(`${frBase()}/${path}`, { method: 'POST', body }); }
  const text = await r.text();
  let data: Record<string, unknown> = {};
  try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 300) }; }
  const ok = r.ok && data.success !== false;
  const { params: _p, tokenUsage: _t, ...resp } = data; // never log echoed auth params
  await db.from('fr_sync_log').insert({ proposal_id: proposalId, action, request: logParams, response: { status: r.status, ...resp }, ok });
  if (!ok) throw new Error(`FieldRoutes ${action} failed (${r.status}): ${String(data.errorMessage ?? data.message ?? text).slice(0, 200)}`);
  return data;
}

async function frUploadPdf(db: Db, proposalId: string, frCustomerId: string, pdf: Uint8Array, filename: string, description: string, showCustomer: boolean) {
  const fd = new FormData();
  const a = frAuth();
  fd.set('customerID', frCustomerId); fd.set('description', description);
  fd.set('showCustomer', showCustomer ? '1' : '0'); fd.set('showTech', '0');
  fd.set('uploadFile', new Blob([pdf], { type: 'application/pdf' }), filename);
  fd.set('authenticationKey', a.authenticationKey); fd.set('authenticationToken', a.authenticationToken);
  const d = await frCall(db, proposalId, 'document_upload', 'document/create', fd, { customerID: frCustomerId, description, filename, bytes: pdf.length });
  return String(d.result ?? '');
}

/** False for FieldRoutes system records (officeID below 1, e.g. customer 10001): the office never sees what is put there
 *  (Nathan 2026-12-04). Only the office id is kept; the customer's details are not logged. Unknown = true (don't block). */
async function frCustomerInOffice(db: Db, proposalId: string, frCustomerId: string) {
  try {
    const r = await fetch(`${frBase()}/customer/get`, { method: 'POST', body: new URLSearchParams({ customerID: frCustomerId, ...frAuth() }) });
    const d = await r.json() as { customer?: { officeID?: string | number } };
    const office = Number(d.customer?.officeID ?? 1);
    await db.from('fr_sync_log').insert({ proposal_id: proposalId, action: 'customer_office_check', request: { customerID: frCustomerId }, response: { status: r.status, officeID: office }, ok: office > 0 });
    return office > 0;
  } catch { return true; }
}

async function frEmployeeId(db: Db, proposalId: string, fname: string, lname: string) {
  const d = await frCall(db, proposalId, 'employee_search', 'employee/search',
    new URLSearchParams({ fname, lname, active: '1', includeData: '1', ...frAuth() }), { fname, lname });
  const ids = (d.employeeIDs ?? []) as (string | number)[];
  const rows = (d.employees ?? []) as { employeeID?: string | number; fname?: string; lname?: string }[];
  const lc = (x?: string) => (x ?? '').trim().toLowerCase();
  const exact = rows.find(e => lc(e.fname) === lc(fname) && lc(e.lname) === lc(lname))
    ?? (rows.filter(e => lc(e.lname) === lc(lname)).length === 1 ? rows.find(e => lc(e.lname) === lc(lname)) : undefined);
  return String(exact?.employeeID ?? (ids.length === 1 ? ids[0] : '')) || null;
}

async function frSoldTasks(db: Db, proposalId: string, frCustomerId: string, text: string) {
  const { data: setting } = await db.from('app_settings').select('value').eq('key', 'sold_task').maybeSingle();
  const cfg = (setting?.value ?? {}) as { mode?: string; category?: number; due_days?: number; people?: { fname: string; lname: string }[] };
  const people = (cfg.people ?? []).slice(0, cfg.mode === 'first' ? 1 : undefined);
  // Due date on the office's calendar (Eastern), same day by default (Nathan 2026-12-04).
  const due = new Date(Date.now() + (cfg.due_days ?? 0) * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const ids: string[] = [], problems: string[] = [];
  for (const [i, person] of people.entries()) {
    // 0 = task, 1 = alert. 'alerts': everyone gets an alert (Nathan 2026-12-04); 'lead_alerts': first person a task, the rest alerts.
    const type = cfg.mode === 'alerts' || (cfg.mode === 'lead_alerts' && i > 0) ? '1' : '0';
    try {
      const emp = await frEmployeeId(db, proposalId, person.fname, person.lname);
      if (!emp) { problems.push(`${person.fname} ${person.lname} not found in FieldRoutes`); continue; }
      const d = await frCall(db, proposalId, 'task_create', 'task/create', new URLSearchParams({
        type, customerID: frCustomerId, category: String(cfg.category ?? 2), assignedTo: emp,
        dueDate: due, task: text, status: '0', ...frAuth(),
      }), { type, customerID: frCustomerId, assignedTo: emp, category: cfg.category ?? 2, dueDate: due, task: text });
      ids.push(String(d.result ?? ''));
    } catch (e) { problems.push((e as Error).message); }
  }
  return { ids, problems };
}

/** Creates the sold job in FieldRoutes: a one-time subscription with the signed lines as add-ons (Nathan 2026-12-11).
 *  Off until app_settings.fr_job.enabled is true. Skipped when the customer left packages out (office adds those by hand)
 *  or when the proposal already has a FieldRoutes subscription. */
async function frCreateJob(db: Db, id: string, frCustomerId: string, lines: Record<string, unknown>[], total: number, declined: boolean) {
  const { data: setting } = await db.from('app_settings').select('value').eq('key', 'fr_job').maybeSingle();
  const cfg = (setting?.value ?? {}) as { enabled?: boolean; service_id?: number };
  if (!cfg.enabled) return { note: undefined as string | undefined };
  const { data: prev } = await db.from('proposals').select('fr_subscription_id').eq('id', id).maybeSingle();
  if (prev?.fr_subscription_id) return { subscription_id: String(prev.fr_subscription_id) };
  if (declined) return { note: 'Customer left packages out, so the FieldRoutes job was not created automatically. Please add it by hand.' };
  const ids = [...new Set(lines.map(l => String(l.price_item_id ?? '')).filter(Boolean))];
  const { data: items } = ids.length ? await db.from('price_items').select('id,fr_product_id').in('id', ids) : { data: [] };
  const prod = new Map((items ?? []).map(i => [String(i.id), i.fr_product_id == null ? null : Number(i.fr_product_id)]));
  const { addons } = buildAddOns(lines.map(l => ({
    name: String(l.name ?? ''), qty: Number(l.qty ?? 0), unit_price: Number(l.unit_price ?? 0), line_total: Number(l.line_total ?? 0),
    fr_product_id: prod.get(String(l.price_item_id ?? '')) ?? null,
  })), total);
  const sub = await frCall(db, id, 'subscription_create', 'subscription/create', new URLSearchParams({
    customerID: frCustomerId, serviceID: String(cfg.service_id ?? 1), frequency: '0', active: '1', ...frAuth(),
  }), { customerID: frCustomerId, serviceID: cfg.service_id ?? 1, frequency: 0 });
  const subId = String(sub.result ?? '');
  if (!subId) throw new Error('FieldRoutes did not return a subscription number');
  await db.from('proposals').update({ fr_subscription_id: subId }).eq('id', id);
  if (addons.length) await frCall(db, id, 'subscription_addons', 'subscription/setInitialAddOns', new URLSearchParams({
    subscriptionID: subId, addons: JSON.stringify(addons), ...frAuth(),
  }), { subscriptionID: subId, addons });
  return { subscription_id: subId };
}

/** Uploads the PDF to the customer's FieldRoutes record; on a signed job also creates the scheduling task(s).
 *  Never fails the save: problems are returned as a note and logged. */
async function writeBack(db: Db, id: string, number: number, frCustomerId: string | null, pdf: Uint8Array, signed: boolean, p: SoldInfo, repName: string, lines: Record<string, unknown>[] = []) {
  if (!frCustomerId) return { note: 'Customer is not in FieldRoutes yet, so nothing was sent there. Pick the customer from the FieldRoutes search to link them.' };
  if (!frBase()) return { note: 'FieldRoutes is not connected.' };
  if (!(await frCustomerInOffice(db, id, frCustomerId))) return { note: `FieldRoutes customer #${frCustomerId} is a system record the office can't see, so nothing was sent there. Pick the customer again from the FieldRoutes search.` };
  const out: { document_id?: string; task_ids?: string[]; subscription_id?: string; note?: string } = {};
  const notes: string[] = [];
  const { data: setting } = await db.from('app_settings').select('value').eq('key', 'sold_task').maybeSingle();
  const cfg = (setting?.value ?? {}) as { upload_unsigned?: boolean; show_customer_signed?: boolean };
  if (!signed) {
    if (cfg.upload_unsigned === false) return { note: 'Unsigned proposals are not sent to FieldRoutes (setting).' };
    const { data: prev } = await db.from('proposals').select('fr_document_id').eq('id', id).maybeSingle();
    if (prev?.fr_document_id) return { document_id: prev.fr_document_id, note: 'The first unsigned copy is already in FieldRoutes; the signed copy will be added when it is signed.' };
  }
  try {
    const desc = signed ? `Signed proposal #${number} (${p.doc.brand})` : `Proposal #${number} - NOT SIGNED (${p.doc.brand})`;
    out.document_id = await frUploadPdf(db, id, frCustomerId, pdf, `proposal-${number}${signed ? '-signed' : ''}.pdf`, desc, signed && !!cfg.show_customer_signed);
    await db.from('proposals').update({ fr_document_id: out.document_id }).eq('id', id);
  } catch (e) { notes.push(`PDF not uploaded to FieldRoutes: ${(e as Error).message}`); }
  if (signed) {
    const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
    const pay = p.payment_method.startsWith('finance') ? 'Regions Bank financing - approval needed before scheduling' : p.payment_method === 'card' ? 'card - customer adds it in the FieldRoutes portal; call if it is not on file' : (p.payment_method || 'not chosen');
    const text = `SOLD - schedule proposal #${number} (${p.doc.brand}). Total ${money(p.quote.total)}` +
      (p.quote.down_amount > 0 ? `, ${money(p.quote.down_amount)} down` : '') + `. Payment: ${pay}. Rep: ${repName}. Signed PDF is in Documents.` +
      (p.doc.blocks.find(b => b.tag === 'declined')?.text.replace(/^Not included at this time \(customer's choice\)/, ' Customer left out for now') ?? '');
    const declined = p.doc.blocks.some(b => b.tag === 'declined');
    let jobText = '';
    try {
      const j = await frCreateJob(db, id, frCustomerId, lines, p.quote.total, declined);
      if (j.subscription_id) { out.subscription_id = j.subscription_id; jobText = ` Job created in FieldRoutes (subscription ${j.subscription_id}) with the sold items as add-ons; book its appointment.`; }
      if (j.note) notes.push(j.note);
    } catch (e) { notes.push(`FieldRoutes job not created: ${(e as Error).message}`); }
    const t = await frSoldTasks(db, id, frCustomerId, text + jobText);
    out.task_ids = t.ids; notes.push(...t.problems);
    if (t.ids.length) await db.from('proposals').update({ fr_task_ids: t.ids }).eq('id', id);
  }
  if (notes.length) out.note = notes.join(' ');
  return out;
}


// ---------- after a proposal is signed (in person or online) ----------
const store = (db: Db) => (path: string, body: Uint8Array, contentType: string) =>
  db.storage.from('proposals').upload(path, body, { contentType, upsert: true }).then(r => { if (r.error) throw r.error; });

type Signed = { id: string; number: number; pdf: Uint8Array; frCustomerId: string | null; email: string | null; firstName: string;
  names: { customer: string; rep: string }; p: SoldInfo; lines: Record<string, unknown>[]; crew?: CrewMap | null;
  address?: string | null; city?: string | null };
/** Customer copy, materials list and FieldRoutes. Never throws for email/BOM/FR problems: they come back as notes. */
async function finishSigned(db: Db, s: Signed) {
  const { id, number, pdf, p, names } = s;
  const dir = `${number}`, up = store(db), c = { email: s.email, first_name: s.firstName }, cust = { fr_customer_id: s.frCustomerId };
    // Customer copy
    let emailed = false, note: string | undefined;
    if (c.email) {
      const cardPortal = p.payment_method === 'card' ? await portalUrl(db).catch(() => null) : false;
      const e = await emailCustomer(c.email, c.first_name ?? '', p.doc.brand, p.doc.company.phone, number, pdf, cardPortal);
      emailed = e.ok; note = e.note;
      if ('response' in e) await db.from('fr_sync_log').insert({ proposal_id: id, action: 'email_customer', response: { body: e.response }, ok: e.ok });
      if (emailed) await db.from('proposals').update({ customer_emailed_at: new Date().toISOString() }).eq('id', id);
    } else note = 'No customer email on file, so no copy was emailed.';

    // Materials list for the office. Never fails the save.
    let bomNote: string | undefined;
    try {
      const bom = await makeBom(db, s.lines);
      const bomPdf = await renderBomPdf(bom, p.doc, number, names.rep, s.crew ?? null);
      await up(`${dir}/bom.pdf`, bomPdf, 'application/pdf');
      await db.from('proposals').update({ bom, bom_pdf_path: `${dir}/bom.pdf` }).eq('id', id).throwOnError();
      const withSigned = bomPdf.length + pdf.length <= MAX_ATTACH;
      const e = await sendEmail({
        to: bomRecipients(), fromName: 'Talent Proposals', subject: `Materials list - SOLD proposal #${number} (${names.customer})`,
        html: `<p>Proposal #${number} for ${esc(names.customer)} was signed. Sold by ${esc(names.rep)}.</p>` +
          `<p>The materials list is attached${bom.has_draft ? ' (some quantities are DRAFT, check before ordering)' : ''}${s.crew ? ', with the rep\'s crew map on the last page' : ''}. The signed proposal is ${withSigned ? 'attached too' : 'in FieldRoutes'}.</p>`,
        attachments: [{ filename: `materials-${number}.pdf`, content: b64(bomPdf) }, ...(withSigned ? [{ filename: `proposal-${number}-signed.pdf`, content: b64(pdf) }] : [])],
      });
      if ('response' in e) await db.from('fr_sync_log').insert({ proposal_id: id, action: 'email_bom', response: { body: e.response }, ok: e.ok });
      bomNote = e.ok ? undefined : `Materials list saved but not emailed: ${e.note}`;
      if (cust.fr_customer_id && frBase() && await frCustomerInOffice(db, id, cust.fr_customer_id)) {
        try { await frUploadPdf(db, id, cust.fr_customer_id, bomPdf, `materials-${number}.pdf`, `Materials list #${number}`, false); }
        catch (err) { bomNote = [bomNote, `Materials list not uploaded to FieldRoutes: ${(err as Error).message}`].filter(Boolean).join(' '); }
      }
    } catch (err) { bomNote = `Materials list failed: ${(err as Error).message}`; console.error('bom', bomNote); }

    const fr = await writeBack(db, id, number, cust.fr_customer_id, pdf, true, p, names.rep, s.lines);
    await drawingToCompanyCam(db, id, number, names.rep, s.address ?? null, s.city ?? null);
    return { emailed, email_note: note, bom_note: bomNote, fr };
}

// ---------- drawing to CompanyCam (Nathan 2026-12-21) ----------
const DRAWING_JPG = /^[0-9a-f-]{36}\/\d{10,16}-\d{1,6}\.jpg$/i;
/** At save time: copy the rep's drawing picture next to the proposal, so it can go to CompanyCam once signed (also
 *  when the customer signs online days later). Never fails the save. */
async function keepDrawing(db: Db, repId: string, dir: string, path: string | null | undefined) {
  if (!path || !DRAWING_JPG.test(path) || !path.startsWith(`${repId}/`)) return;
  try {
    const { data: blob, error } = await db.storage.from('rep-photos').download(path);
    if (error || !blob) throw new Error(error?.message ?? 'missing');
    await store(db)(`${dir}/drawing.jpg`, new Uint8Array(await blob.arrayBuffer()), 'image/jpeg');
  } catch (e) { console.error('drawing copy', (e as Error).message); }
}
/** Once signed: the drawing goes on the home's CompanyCam job for the crew (or waits until the job is made). */
async function drawingToCompanyCam(db: Db, id: string, number: number, rep: string, address: string | null, city: string | null) {
  const token = Deno.env.get('COMPANYCAM_TOKEN');
  if (!token || !address) return;
  try {
    const path = `${number}/drawing.jpg`;
    const { data: there } = await db.storage.from('proposals').list(`${number}`, { search: 'drawing.jpg' });
    if (!there?.some((f: { name: string }) => f.name === 'drawing.jpg')) return;
    const caption = `Crew map - SOLD proposal #${number} - ${rep} - ${new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York' })}`;
    const r = await pushDrawing(db, token, { bucket: 'proposals', path, address, city, caption, proposalId: id });
    await db.from('fr_sync_log').insert({ proposal_id: id, action: 'cc_drawing', response: r, ok: true });
  } catch (e) {
    await db.from('fr_sync_log').insert({ proposal_id: id, action: 'cc_drawing', response: { error: (e as Error).message }, ok: false });
  }
}

// Microsoft refuses emails over about 4 MB, so a big scan is left off and the email points to FieldRoutes instead.
const MAX_ATTACH = 2_700_000;

// ---------- signed alert ----------
/** Lindsey, John and the rep who sent it get an email whenever a proposal is signed, in person or online (Nathan 2026-12-04). */
const signedAlertTo = () => (Deno.env.get('SIGNED_ALERT_TO') || 'lindsey@talenttermite.com,johntessier@talenttermite.com').split(',').map(x => x.trim()).filter(Boolean);
type Alert = { id: string; number: number; customer: string; rep: string; online: boolean; outside?: { by: string }; payment: string; total: number; down: number; outNames: string[]; pdf: Uint8Array };
async function signedAlert(db: Db, a: Alert) {
  try {
    const { data: row } = await db.from('proposals').select('rep_id').eq('id', a.id).maybeSingle();
    const { data: u } = row?.rep_id ? await db.auth.admin.getUserById(String(row.rep_id)) : { data: null };
    const to = [...new Set([u?.user?.email, ...signedAlertTo()].filter((x): x is string => !!x).map(x => x.toLowerCase()))];
    const e = await sendEmail({ to, fromName: 'Talent Proposals', ...signedEmail({ ...a, attached: a.pdf.length <= MAX_ATTACH }),
      attachments: a.pdf.length <= MAX_ATTACH ? [{ filename: `proposal-${a.number}-signed.pdf`, content: b64(a.pdf) }] : [] });
    if ('response' in e) await db.from('fr_sync_log').insert({ proposal_id: a.id, action: 'email_signed_alert', response: { body: e.response }, ok: e.ok });
  } catch (e) { console.error('signed alert', (e as Error).message); }
}

// Custom items (Nathan 2026-12-22): the rep typed the work and the price, so Nathan and John hear about each one.
const customAlertTo = () => (Deno.env.get('CUSTOM_ALERT_TO') || 'nathan@talenttermite.com,johntessier@talenttermite.com').split(',').map(x => x.trim()).filter(Boolean);
async function customAlert(db: Db, a: { id: string; number: number; rep: string; customer: string; signed: boolean; lines: Record<string, unknown>[] }) {
  const custom = a.lines.filter(l => String(l.name ?? '') === 'Custom item');
  if (!custom.length) return;
  try {
    const money = (n: unknown) => Number(n ?? 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
    const rows = custom.map(l => `<li>${esc(String(l.description ?? '').slice(0, 300))}: <b>${money(l.line_total)}</b></li>`).join('');
    const e = await sendEmail({ to: customAlertTo(), fromName: 'Talent Proposals', attachments: [],
      subject: `Custom price on proposal #${a.number} (${a.rep})`,
      html: `<p>${esc(a.rep)} ${a.signed ? 'had a customer sign' : 'sent'} proposal #${a.number} for ${esc(a.customer || 'a customer')} with a custom item priced by the rep:</p><ul>${rows}</ul><p>Sent by the Talent app.</p>` });
    if ('response' in e) await db.from('fr_sync_log').insert({ proposal_id: a.id, action: 'email_custom_alert', response: { body: e.response }, ok: e.ok });
  } catch (e) { console.error('custom alert', (e as Error).message); }
}

// ---------- email to sign ----------
const appUrl = () => (Deno.env.get('APP_URL') || 'https://talenttermite.netlify.app').replace(/\/+$/, '');
const clientIp = (req: Request) => (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || null;
const tokenHash = (t: string) => sha256(new TextEncoder().encode(t));
const SIGN_DAYS = 30;

/** Subject of the "review and sign" email: personal and plain, no internal proposal number (Nathan 2026-12-18).
 *  e.g. "Nathan, your proposal from John at Talent Foundation Solutions". */
function signSubject(firstName: string, repName: string, brand: string) {
  const first = (firstName || '').trim();
  const rep = (repName || '').trim().split(/\s+/)[0] || '';
  const from = rep && rep.toLowerCase() !== 'talent' ? `from ${rep} at ${brand}` : `from ${brand}`;
  return first ? `${first}, your proposal ${from}` : `Your proposal ${from}`;
}

async function emailToSign(db: Db, id: string, number: number, to: string | null, firstName: string, doc: Doc, pdf: Uint8Array, repName: string) {
  if (!to) return { emailed: false, note: 'No customer email on file, so the proposal was not emailed.' };
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const token = b64(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const expires = new Date(Date.now() + SIGN_DAYS * 86400000);
  await db.from('proposals').update({ sign_token_hash: await tokenHash(token), sign_expires_at: expires.toISOString(), sign_email_to: to }).eq('id', id).throwOnError();
  const link = `${appUrl()}/?sign=${token}`;
  const e = await sendEmail({
    to: [to], fromName: doc.brand, subject: signSubject(firstName, repName, doc.brand),
    html: `<p>Hi ${esc(firstName || 'there')},</p><p>Thank you for meeting with ${esc(repName)}. Your proposal is attached so you can look it over.</p>` +
      `<p>When you are ready, you can review and sign it online:</p>` +
      `<p><a href="${esc(link)}" style="display:inline-block;padding:12px 18px;background:#3d7a1f;color:#fff;border-radius:8px;text-decoration:none;font-weight:600">Review and sign</a></p>` +
      `<p>This link is just for you and works until ${expires.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric' })}. ` +
      `Questions? Call us at ${esc(doc.company.phone)}.</p><p>${esc(doc.brand)}</p>`,
    attachments: [{ filename: `${doc.brand.replace(/\s+/g, '-')}-proposal-${number}.pdf`, content: b64(pdf) }],
  });
  if ('response' in e) await db.from('fr_sync_log').insert({ proposal_id: id, action: 'email_sign_link', response: { body: e.response }, ok: e.ok });
  if (e.ok) await db.from('proposals').update({ sign_emailed_at: new Date().toISOString() }).eq('id', id);
  return { emailed: e.ok, note: e.ok ? undefined : (e.note === 'Email is not set up yet.' ? 'Email is not set up yet, so the proposal was saved but not emailed.' : `${e.note} The proposal was saved but not emailed.`) };
}

const METHOD_TEXT: Record<Exclude<Payload['payment_method'], ''>, string> = {
  check_cash: 'Check or cash', card: 'Card (FieldRoutes Payments)',
  finance_sac: 'Regions Bank: 9 months same as cash (loan code D4377)', finance_5yr: 'Regions Bank: 9.99% APR 5-year loan (loan code DEL2674)',
};
const FIN_NOTE = 'No penalty for early payoff. Subject to credit approval.';
/** The customer's payment choice replaces the line under "Payment" in the saved proposal. */
function withPayment(doc: Doc, method: Exclude<Payload['payment_method'], ''>): Doc {
  const blocks = [...doc.blocks];
  const h = blocks.findIndex(b => b.kind === 'h' && b.text === 'Payment');
  if (h >= 0 && blocks[h + 1]?.kind === 'p') {
    blocks[h + 1] = { kind: 'p', text: METHOD_TEXT[method] };
    if (blocks[h + 2]?.kind === 'small' && blocks[h + 2].text === FIN_NOTE) blocks.splice(h + 2, 1);
    if (method.startsWith('finance')) blocks.splice(h + 2, 0, { kind: 'small', text: FIN_NOTE });
  }
  return { ...doc, blocks };
}
/** Final start and completion dates, and what the customer acknowledged, kept with the signed proposal. */
const asSigned = (doc: Doc, at: string): Doc => doc.contract
  ? { ...doc, blocks: stampSchedule(doc.blocks, doc.contract, new Date(at), true), contract: { ...doc.contract, ack: { statement: at, cancel: at } } } : doc;
const methodOf = (pm: string | null, plan: string | null): Payload['payment_method'] =>
  pm === 'financing' ? (plan === 'regions_5yr' ? 'finance_5yr' : 'finance_sac') : (pm === 'check_cash' || pm === 'card' ? pm : '');

/** Count the open and email the rep who sent it (email only, never text; Nathan 2026-12-04). At most one email per 12 hours. */
async function noteView(db: Db, id: string, number: number, repId: string, cust: { first_name: string | null; last_name: string | null; phone?: string | null; address?: string | null }, total: number): Promise<string | null> {
  let viewId: string | null = null;
  const { data, error } = await db.rpc('start_proposal_view', { pid: id });
  if (error) throw error;
  const v = (data as { view_id: string; view_count: number; notify: boolean }[] | null)?.[0];
  if (v) viewId = v.view_id;
  if (!v?.notify) return viewId;
  const { data: u } = await db.auth.admin.getUserById(repId);
  const to = u?.user?.email;
  if (!to) return viewId;
  const e = await sendEmail({ to: [to], fromName: 'Talent Proposals', ...viewEmail(number, cust, total, v.view_count), attachments: [] });
  if ('response' in e) await db.from('fr_sync_log').insert({ proposal_id: id, action: 'email_rep_viewed', response: { body: e.response }, ok: e.ok });
  return viewId;
}

type PublicReq = { action: 'view' | 'opened' | 'sign' | 'ping'; quiet?: boolean; token?: string; view_id?: string; seconds?: number; updated_at?: string; name?: string; signature?: string; method?: string; agree?: boolean; ack?: boolean; declined?: unknown;
  /** The page showed $0 down because they picked financing. Older open pages don't send it and sign what they showed. */
  no_down?: boolean };
async function customerLink(db: Db, req: Request, b: PublicReq) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(b.token ?? '')) return json({ error: 'This link is not valid.' }, 404);
  type LinkRow = { id: string; number: number; status: string; doc: Doc; total: number; down_payment_amount: number | null; payment_method: string | null;
    financing_plan: string | null; updated_at: string; sign_expires_at: string | null; first_viewed_at: string | null; rep_id: string; crew_map: unknown; customer: unknown; rep: unknown };
  const { data: r } = await db.from('proposals')
    .select('id, number, status, doc, total, down_payment_amount, payment_method, financing_plan, updated_at, sign_expires_at, first_viewed_at, rep_id, crew_map, customer:customers(first_name, last_name, email, phone, address, city, fr_customer_id), rep:profiles!proposals_rep_id_fkey(full_name)')
    .eq('sign_token_hash', await tokenHash(b.token!)).maybeSingle() as unknown as { data: LinkRow | null };
  if (!r) return json({ error: 'This link is not valid anymore. A newer one may have been sent, or call us.' }, 404);
  const saved = r.doc as Doc, phone = saved?.company?.phone ?? '';
  // Start and completion dates count from the day the customer signs, so the page shows them as of today.
  const doc: Doc = saved?.contract ? { ...saved, blocks: stampSchedule(saved.blocks, saved.contract, new Date(), false) } : saved;
  if (r.status === 'signed') return json({ signed: true, number: r.number, brand: doc.brand, phone });
  if (!['sent', 'viewed'].includes(r.status) || !r.sign_expires_at || new Date(r.sign_expires_at) < new Date())
    return json({ error: `This link has expired. Call us at ${phone} and we will send a new one.` }, 410);
  const cust = r.customer as unknown as { first_name: string | null; last_name: string | null; email: string | null; fr_customer_id: string | null; address?: string | null; city?: string | null };
  const repName = (r.rep as unknown as { full_name: string } | null)?.full_name ?? 'Talent';

  if (b.action === 'ping') { // how long the page stayed on screen (Nathan 2026-12-18)
    if (/^[0-9a-f-]{36}$/i.test(b.view_id ?? '') && Number.isFinite(Number(b.seconds)))
      await db.rpc('ping_proposal_view', { pid: r.id, vid: b.view_id, secs: Math.round(Number(b.seconds)) });
    return json({ ok: true });
  }
  // Email security scanners load this page by themselves and set off "opened their proposal" (Nathan 2026-12-23). The page now
  // loads with quiet and sends 'opened' at the first tap, scroll or key; opens from Microsoft's scanners never count.
  const countOpen = () => isMailScanner(clientIp(req)) ? Promise.resolve(null)
    : noteView(db, r.id, r.number, r.rep_id, cust, Number(r.total)).catch(e => { console.error('view', (e as Error).message); return null; });
  if (b.action === 'opened') return json({ view_id: await countOpen() });
  if (b.action === 'view') {
    const viewId = b.quiet ? null : await countOpen();
    return json({ signed: false, view_id: viewId, number: r.number, doc, updated_at: r.updated_at, payment_method: methodOf(r.payment_method, r.financing_plan),
      customer_name: `${cust.first_name ?? ''} ${cust.last_name ?? ''}`.trim(), rep_name: repName, portal_url: await portalUrl(db) });
  }

  // sign
  const method = b.method as Exclude<Payload['payment_method'], ''>;
  if (!(method in METHOD_TEXT)) return json({ error: 'Choose how you would like to pay.' }, 400);
  if (!b.agree) return json({ error: 'Please agree to sign electronically.' }, 400);
  if (doc.contract && !b.ack) return json({ error: 'Please check both acknowledgments above your signature.' }, 400);
  const name = (b.name ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < 3 || name.length > 80) return json({ error: 'Type your full name.' }, 400);
  if ((b.signature ?? '').length > 600_000) return json({ error: 'The signature is too large. Clear it and sign again.' }, 400);
  if (b.updated_at !== r.updated_at) return json({ error: 'This proposal was just updated. Reload the page to see the latest version, then sign.', reload: true }, 409);
  let sig: Uint8Array;
  try { sig = pngBytes(b.signature ?? ''); } catch { return json({ error: 'Please sign in the box.' }, 400); }
  // Whole packages the customer left out (never single lines).
  const declined = Array.isArray(b.declined) ? [...new Set(b.declined.map(String))] : [];
  const choice = doc.choice;
  if (declined.length && (!choice || declined.some(k => !choice.packages.some(p => p.key === k)))) return json({ error: 'This proposal was just updated. Reload the page.', reload: true }, 409);
  if (choice && declined.length >= choice.packages.length) return json({ error: 'Keep at least one package to sign.' }, 400);
  const kept = declined.length && choice ? choiceTotals(choice, declined) : null;
  const outNames = choice ? choice.packages.filter(p => declined.includes(p.key)).map(p => p.name) : [];
  // Financing picked here covers the whole job, so the 25% down payment drops off. One the rep set up with financing stays as written.
  const noDown = b.no_down === true && method.startsWith('finance') && r.payment_method !== 'financing';
  const keptBlocks = kept && choice ? chosenBlocks(doc.blocks, choice, declined) : doc.blocks;
  const keptDoc: Doc = { ...doc, blocks: noDown ? financedBlocks(keptBlocks) : keptBlocks, choice: undefined };
  const down = noDown ? { amount: 0, pct: 0 } : kept ? kept.down : { amount: Number(r.down_payment_amount ?? 0), pct: null };

  // Claim it first so two taps (or the rep signing at the same time) can never make two signed copies.
  const signedAt = new Date().toISOString();
  const fin = method === 'finance_sac' ? 'regions_9mo_sac' : method === 'finance_5yr' ? 'regions_5yr' : null;
  const { data: claimed } = await db.from('proposals').update({ status: 'signed', signed_at: signedAt, sign_token_hash: null, signed_via: 'email_link' })
    .eq('id', r.id).in('status', ['sent', 'viewed']).eq('updated_at', r.updated_at).select('id');
  if (!claimed?.length) return json({ error: 'This proposal was just updated or signed. Reload the page.', reload: true }, 409);
  try {
    const signedDoc = asSigned(withPayment(keptDoc, method), signedAt);
    const names = { customer: name, rep: repName };
    const pdf = await withEducation(db, await withPastWork(db, await withStatement(await renderPdf(signedDoc, r.number, { customer: sig, rep: null }, names, signedAt, await loadBlockPhotos(db, signedDoc.blocks)), signedDoc), signedDoc.brand, signedDoc.pastWork), signedDoc.brand, signedDoc.education);
    const hash = await sha256(pdf), dir = `${r.number}`, up = store(db);
    await up(`${dir}/signed.pdf`, pdf, 'application/pdf');
    await up(`${dir}/sig-customer.png`, sig, 'image/png');
    const ip = clientIp(req);
    await db.from('signatures').insert({ proposal_id: r.id, signer_role: 'customer', signer_name: name, signature_image_path: `${dir}/sig-customer.png`,
      signed_at: signedAt, ip_address: ip, user_agent: req.headers.get('user-agent'), document_sha256: hash, signed_pdf_path: `${dir}/signed.pdf` }).throwOnError();
    await db.from('proposals').update({ signed_pdf_path: `${dir}/signed.pdf`, signed_pdf_sha256: hash, doc: signedDoc,
      payment_method: fin ? 'financing' : method, financing_plan: fin, updated_at: signedAt,
      ...(noDown ? { down_payment_amount: 0, down_payment_pct: 0 } : {}) }).eq('id', r.id).throwOnError();
    if (kept) {
      // Saved lines and prices follow what the customer kept; the left-out packages stay in app_draft and in the note on the PDF.
      await db.from('proposals').update({ subtotal: kept.subtotal, discount_amount: kept.discountAmount, total: kept.total,
        down_payment_amount: down.amount, down_payment_pct: down.pct }).eq('id', r.id).throwOnError();
      await db.from('proposal_lines').delete().eq('proposal_id', r.id).in('option_group', outNames).throwOnError();
      const { error: ce } = await db.rpc('compute_proposal_costing', { pid: r.id });
      if (ce) console.error('costing', ce.message);
    }
    const { data: lines } = await db.from('proposal_lines').select('price_item_id, name, qty, unit_price, line_total').eq('proposal_id', r.id) as unknown as { data: Record<string, unknown>[] | null };
    const p: SoldInfo = { payment_method: method, doc: signedDoc, quote: { total: kept ? kept.total : Number(r.total), down_amount: down.amount } };
    const done = await finishSigned(db, { id: r.id, number: r.number, pdf, frCustomerId: cust.fr_customer_id, email: cust.email, firstName: cust.first_name ?? '', names, p, lines: lines ?? [], crew: cleanMap(r.crew_map), address: cust.address ?? null, city: cust.city ?? null });
    await signedAlert(db, { id: r.id, number: r.number, customer: names.customer, rep: repName, online: true, payment: METHOD_TEXT[method],
      total: p.quote.total, down: p.quote.down_amount, outNames, pdf });
    return json({ signed: true, number: r.number, emailed: done.emailed, card: method === 'card', portal_url: method === 'card' ? await portalUrl(db) : null, brand: doc.brand, phone });
  } catch (e) {
    // Put it back so the customer can try again.
    await db.from('proposals').update({ status: 'viewed', signed_at: null, sign_token_hash: await tokenHash(b.token!), signed_via: null }).eq('id', r.id);
    console.error('customer sign', (e as Error).message);
    return json({ error: 'Something went wrong saving your signature. Please try again, or call us.' }, 500);
  }
}

// ---------- re-send the "Review and sign" email (Nathan 2026-12-18) ----------
// Reps re-send their own; office (Lindsey), managers and admins (John, Nathan) any. Sends a fresh link (the old one stops
// working) with the saved unsigned PDF. An email typed here replaces the one on the customer record.
type ResendReq = { action: 'resend'; proposal_id?: string; email?: string };
async function resend(db: Db, me: { id: string; role: string | null }, b: ResendReq) {
  if (!/^[0-9a-f-]{36}$/i.test(b.proposal_id ?? '')) return json({ error: 'Missing proposal.' }, 400);
  const { data: r } = await db.from('proposals')
    .select('id, number, status, doc, rep_id, unsigned_pdf_path, customer_id, customer:customers(first_name, email), rep:profiles!proposals_rep_id_fkey(full_name)')
    .eq('id', b.proposal_id!).maybeSingle() as unknown as { data: { id: string; number: number; status: string; doc: Doc; rep_id: string; unsigned_pdf_path: string | null;
      customer_id: string; customer: { first_name: string | null; email: string | null } | null; rep: { full_name: string | null } | null } | null };
  if (!r) return json({ error: 'Proposal not found.' }, 404);
  if (r.rep_id !== me.id && !['office', 'manager', 'admin'].includes(me.role ?? '')) return json({ error: 'Only the rep who wrote it, the office or a manager can re-send it.' }, 403);
  if (!['sent', 'viewed'].includes(r.status)) return json({ error: `#${r.number} is ${r.status}, so it can't be re-sent.` }, 409);
  const email = (b.email ?? '').trim() || r.customer?.email || '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Type the customer\'s email.' }, 400);
  if (!r.unsigned_pdf_path) return json({ error: 'This proposal has no saved PDF. Use "Open to sign" and save it again.' }, 409);
  const { data: file, error: fe } = await db.storage.from('proposals').download(r.unsigned_pdf_path);
  if (fe || !file) return json({ error: 'Could not load the saved PDF. Try again.' }, 500);
  if (email !== r.customer?.email) await db.from('customers').update({ email, updated_at: new Date().toISOString() }).eq('id', r.customer_id);
  const sent = await emailToSign(db, r.id, r.number, email, r.customer?.first_name ?? '', r.doc, new Uint8Array(await file.arrayBuffer()), r.rep?.full_name ?? 'Talent');
  if (!sent.emailed) return json({ error: sent.note ?? 'The email did not go out.' }, 502);
  const { data: cnt } = await db.from('proposals').select('resend_count').eq('id', r.id).single();
  await db.from('proposals').update({ resend_count: (cnt?.resend_count ?? 0) + 1, last_resent_at: new Date().toISOString(), last_resent_by: me.id }).eq('id', r.id);
  return json({ ok: true, number: r.number, to: email });
}

// ---------- signed outside the app (Nathan 2026-12-23) ----------
// The seller's agent had the PDF signed in Authentisign and emailed it back (#11), so the app never knew. Same people as re-send.
// Everything a signed proposal does happens (FieldRoutes, materials list, alerts) except the customer's copy: they already have it.
async function recordSigned(db: Db, me: { id: string; role: string | null; full_name: string | null }, b: OutsideReq) {
  if (!/^[0-9a-f-]{36}$/i.test(b.proposal_id ?? '')) return json({ error: 'Missing proposal.' }, 400);
  type Row = { id: string; number: number; status: string; doc: Doc; rep_id: string; total: number; down_payment_amount: number | null; payment_method: string | null; financing_plan: string | null;
    crew_map: unknown; sent_at: string | null; sign_token_hash: string | null; updated_at: string;
    customer: { fr_customer_id: string | null; address: string | null; city: string | null } | null; rep: { full_name: string | null } | null };
  const { data: r } = await db.from('proposals')
    .select('id, number, status, doc, rep_id, total, down_payment_amount, payment_method, financing_plan, crew_map, sent_at, sign_token_hash, updated_at, customer:customers(fr_customer_id, address, city), rep:profiles!proposals_rep_id_fkey(full_name)')
    .eq('id', b.proposal_id!).maybeSingle() as unknown as { data: Row | null };
  if (!r) return json({ error: 'Proposal not found.' }, 404);
  if (r.rep_id !== me.id && !['office', 'manager', 'admin'].includes(me.role ?? '')) return json({ error: 'Only the rep who wrote it, the office or a manager can mark it signed.' }, 403);
  if (!['sent', 'viewed'].includes(r.status)) return json({ error: `#${r.number} is already ${r.status}.` }, 409);
  const c = checkOutside(b, r.sent_at, new Date());
  if ('error' in c) return json({ error: c.error }, 400);

  // The method they picked, or the one already on the proposal. It may stay blank: the office asks.
  const method = c.method || methodOf(r.payment_method, r.financing_plan);
  const fin = method === 'finance_sac' ? 'regions_9mo_sac' : method === 'finance_5yr' ? 'regions_5yr' : null;
  const now = new Date().toISOString();
  // Claim it first so two taps, or the customer signing online right now, can never make two signed copies.
  const { data: claimed } = await db.from('proposals').update({ status: 'signed', signed_at: c.signedAt, sign_token_hash: null, signed_via: 'outside', signed_recorded_by: me.id })
    .eq('id', r.id).in('status', ['sent', 'viewed']).eq('updated_at', r.updated_at).select('id');
  if (!claimed?.length) return json({ error: 'This proposal was just updated or signed. Refresh the list.' }, 409);
  const p: SoldInfo = { payment_method: method, doc: { ...r.doc, choice: undefined }, quote: { total: Number(r.total), down_amount: Number(r.down_payment_amount ?? 0) } };
  const names = { customer: c.signer, rep: r.rep?.full_name ?? 'Talent' };
  let lines: Record<string, unknown>[] = [];
  try {
    const path = `${r.number}/signed.pdf`, hash = await sha256(c.pdf);
    await store(db)(path, c.pdf, 'application/pdf');
    const { data: l } = await db.from('proposal_lines').select('price_item_id, name, qty, unit_price, line_total').eq('proposal_id', r.id).throwOnError() as unknown as { data: Record<string, unknown>[] | null };
    lines = l ?? [];
    await db.from('proposals').update({ signed_pdf_path: path, signed_pdf_sha256: hash, updated_at: now,
      ...(method ? { payment_method: fin ? 'financing' : method, financing_plan: fin } : {}) }).eq('id', r.id).throwOnError();
    await db.from('signatures').insert({ proposal_id: r.id, signer_role: 'customer', signer_name: c.signer, signature_image_path: null,
      signed_at: c.signedAt, document_sha256: hash, signed_pdf_path: path }).throwOnError();
  } catch (e) {
    await db.from('proposals').update({ status: r.status, signed_at: null, sign_token_hash: r.sign_token_hash, signed_via: null, signed_recorded_by: null,
      signed_pdf_path: null, signed_pdf_sha256: null, updated_at: r.updated_at, payment_method: r.payment_method, financing_plan: r.financing_plan }).eq('id', r.id);
    console.error('record signed', (e as { message?: string }).message);
    return json({ error: 'Could not save the signed copy. Nothing was changed. Try again.' }, 500);
  }
  const done = await finishSigned(db, { id: r.id, number: r.number, pdf: c.pdf, frCustomerId: r.customer?.fr_customer_id ?? null, email: null, firstName: '', names, p, lines,
    crew: cleanMap(r.crew_map), address: r.customer?.address ?? null, city: r.customer?.city ?? null });
  await signedAlert(db, { id: r.id, number: r.number, customer: c.signer, rep: names.rep, online: false, outside: { by: me.full_name ?? 'the office' },
    payment: method ? METHOD_TEXT[method] : 'not chosen yet', total: p.quote.total, down: p.quote.down_amount, outNames: [], pdf: c.pdf });
  return json({ ok: true, number: r.number, notes: [done.bom_note, done.fr?.note].filter(Boolean) });
}

// ---------- handler ----------
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const url = Deno.env.get('SUPABASE_URL')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const db = createClient(url, service, { auth: { persistSession: false } });

  let p: Payload;
  try { p = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const pub = p as unknown as PublicReq;
  if (pub.action === 'view' || pub.action === 'opened' || pub.action === 'sign' || pub.action === 'ping') return customerLink(db, req, pub);

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: u } = await db.auth.getUser(jwt);
  if (!u?.user) return json({ error: 'Sign in again to send this proposal.' }, 401);
  const { data: rep } = await db.from('profiles').select('id, full_name, active, role').eq('id', u.user.id).maybeSingle();
  if (!rep?.active) return json({ error: 'Your login is not set up as a Talent user yet. Ask Nathan or John.' }, 403);
  if ((p as unknown as { action?: string }).action === 'resend') return resend(db, rep, p as unknown as ResendReq);

  if ((p as unknown as { action?: string }).action === 'record_signed') return recordSigned(db, rep, p as unknown as OutsideReq);

  if (!/^[0-9a-f-]{36}$/i.test(p.client_ref ?? '')) return json({ error: 'Missing client_ref' }, 400);
  const signing = !!(p.signatures?.customer && p.signatures?.rep && p.signed_at);
  if (signing && p.doc.contract) {
    if (!p.signatures!.ack) return json({ error: 'The customer needs to check both acknowledgments above the signature.' }, 400);
    p.doc = asSigned(p.doc, p.signed_at!);
  }

  // Same client_ref again: a signed proposal is final; an unsigned one is updated in place.
  const isSigned = (x: { id: string; number: number; customer_emailed_at: string | null }) => signing
    ? json({ proposal_id: x.id, number: x.number, status: 'signed', emailed: !!x.customer_emailed_at }) // a retry of the same signing
    : json({ error: `#${x.number} is already signed, so it can't be changed. To change the work, find it with Search and tap Duplicate.` }, 409);
  const { data: existing } = await db.from('proposals').select('id, number, status, customer_emailed_at').eq('client_ref', p.client_ref).maybeSingle();
  if (existing?.status === 'signed') return isSigned(existing);

  // Quantities, totals and who approved the discount: 10% and up needs John, Ian or Nathan, except military 10% on its own.
  const military = (p.app_draft?.work as { military?: unknown } | undefined)?.military === true;
  const problem = checkProposal({ quote: p.quote, lines: p.lines, military, doc: p.doc });
  if (problem) return json({ error: problem }, 400);

  try {
    const sigs = signing ? { customer: pngBytes(p.signatures!.customer), rep: pngBytes(p.signatures!.rep) } : null;
    const c = p.customer;

    // Customer: match on the FieldRoutes id when we have one
    const cust = {
      fr_customer_id: c.fr_customer_id || null, first_name: c.first_name, last_name: c.last_name, company: c.company || null,
      phone: c.phone || null, email: c.email || null, address: c.address, city: c.city || null, state: c.state || 'VA', zip: c.zip || null,
      updated_at: new Date().toISOString(),
    };
    let customerId: string;
    const found = cust.fr_customer_id
      ? (await db.from('customers').select('id').eq('fr_customer_id', cust.fr_customer_id).maybeSingle()).data : null;
    if (found) { customerId = found.id; await db.from('customers').update(cust).eq('id', customerId).throwOnError(); }
    else customerId = (await db.from('customers').insert({ ...cust, created_by: rep.id }).select('id').single().throwOnError()).data!.id;

    const fin = p.payment_method === 'finance_sac' ? 'regions_9mo_sac' : p.payment_method === 'finance_5yr' ? 'regions_5yr' : null;
    const now = new Date().toISOString();
    const row = {
      client_ref: p.client_ref, customer_id: customerId, brand: p.brand, status: signing ? 'signed' : 'sent',
      subtotal: p.quote.subtotal, discount_pct: p.quote.discount_pct, discount_amount: p.quote.discount_amount, total: p.quote.total,
      discount_approval: approvalFor(p.quote.discount_pct, military), discount_approver_name: p.quote.approver,
      payment_method: fin ? 'financing' : (p.payment_method || null), financing_plan: fin,
      down_payment_amount: p.quote.down_amount, down_payment_pct: p.quote.down_pct,
      price_book_version: p.price_book.loaded_at, price_book_source: p.price_book.source,
      top_down_ack: p.top_down_ack, doc: p.doc, app_draft: p.app_draft ?? null, crew_map: cleanMap(p.crew_map), signed_at: signing ? p.signed_at : null, updated_at: now,
      ...(signing ? { sign_token_hash: null, signed_via: 'in_person' } : {}),
    };
    let id: string, number: number;
    if (existing) {
      id = existing.id; number = existing.number;
      // Signed from the email link while this was on its way: leave the signed copy alone.
      const { data: open } = await db.from('proposals').update(row).eq('id', id).neq('status', 'signed').select('id').throwOnError();
      if (!open?.length) return isSigned(existing);
      for (const t of ['proposal_lines', 'drawings', 'inspection_answers', 'inspection_header'])
        await db.from(t).delete().eq('proposal_id', id).throwOnError();
    } else {
      const { data: prop } = await db.from('proposals').insert({ ...row, rep_id: rep.id, sent_at: now }).select('id, number').single().throwOnError();
      id = prop!.id; number = prop!.number;
    }

    await db.from('proposal_lines').insert(p.lines.map(l => ({ ...l, proposal_id: id }))).throwOnError();
    await customAlert(db, { id, number, rep: rep.full_name, customer: `${c.first_name ?? ''} ${c.last_name ?? ''}`.trim(), signed: !!signing, lines: p.lines });
    if (p.drawings.length) await db.from('drawings').insert(p.drawings.map(d => ({ ...d, proposal_id: id }))).throwOnError();
    if (p.answers.length) await db.from('inspection_answers').insert(p.answers.map(a => ({ ...a, proposal_id: id }))).throwOnError();
    await db.from('inspection_header').insert({ proposal_id: id, technician_id: rep.id, inspected_on: now.slice(0, 10), comments: p.comments || null }).throwOnError();

    // PDF
    // Printed name of whoever signed (Nathan 2026-12-10: signatures can be hard to read); falls back to the customer record.
    const printed = String(p.signatures?.customer_name ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
    const names = { customer: (sigs && printed.length >= 2 ? printed : '') || `${c.first_name ?? ''} ${c.last_name ?? ''}`.trim(), rep: rep.full_name };
    const pdf = await withEducation(db, await withPastWork(db, await withStatement(await renderPdf(p.doc, number, sigs, names, signing ? p.signed_at : null, await loadBlockPhotos(db, p.doc.blocks)), p.doc), p.doc.brand, p.doc.pastWork), p.doc.brand, p.doc.education);
    const hash = await sha256(pdf);
    const dir = `${number}`;
    const up = store(db);
    await keepDrawing(db, rep.id, dir, p.drawing_image);

    if (!sigs) {
      await up(`${dir}/unsigned.pdf`, pdf, 'application/pdf');
      await db.from('proposals').update({ unsigned_pdf_path: `${dir}/unsigned.pdf` }).eq('id', id).throwOnError();
      const fr = await writeBack(db, id, number, cust.fr_customer_id, pdf, false, p, names.rep);
      const sign = p.email_to_sign ? await emailToSign(db, id, number, c.email, c.first_name ?? '', p.doc, pdf, names.rep) : undefined;
      return json({ proposal_id: id, number, status: 'sent', emailed: false, fr, sign_emailed: sign?.emailed ?? false, sign_note: sign?.note });
    }

    await up(`${dir}/signed.pdf`, pdf, 'application/pdf');
    await up(`${dir}/sig-customer.png`, sigs.customer, 'image/png');
    await up(`${dir}/sig-rep.png`, sigs.rep, 'image/png');

    const ip = clientIp(req);
    const ua = req.headers.get('user-agent');
    await db.from('signatures').insert([
      { proposal_id: id, signer_role: 'customer', signer_name: names.customer, signature_image_path: `${dir}/sig-customer.png`, signed_at: p.signed_at, ip_address: ip, user_agent: ua, document_sha256: hash, signed_pdf_path: `${dir}/signed.pdf` },
      { proposal_id: id, signer_role: 'rep', signer_name: names.rep, signature_image_path: `${dir}/sig-rep.png`, signed_at: p.signed_at, ip_address: ip, user_agent: ua, document_sha256: hash, signed_pdf_path: `${dir}/signed.pdf` },
    ]).throwOnError();
    await db.from('proposals').update({ signed_pdf_path: `${dir}/signed.pdf`, signed_pdf_sha256: hash }).eq('id', id).throwOnError();

    const done = await finishSigned(db, { id, number, pdf, frCustomerId: cust.fr_customer_id, email: c.email, firstName: c.first_name ?? '', names, p, lines: p.lines, crew: cleanMap(p.crew_map), address: c.address ?? null, city: c.city ?? null });
    await signedAlert(db, { id, number, customer: names.customer, rep: names.rep, online: false,
      payment: p.payment_method ? METHOD_TEXT[p.payment_method] : 'not chosen', total: p.quote.total, down: p.quote.down_amount, outNames: [], pdf });
    return json({ proposal_id: id, number, status: 'signed', ...done });
  } catch (e) {
    const msg = (e as { message?: string }).message ?? String(e);
    console.error('submit-proposal', msg);
    return json({ error: `Could not save: ${msg.slice(0, 300)}` }, 500);
  }
});
