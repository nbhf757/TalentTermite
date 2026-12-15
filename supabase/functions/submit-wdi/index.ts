// Saves a WDI inspection from the app (Nathan 2026-12-03), makes the NPMA-33 and Moisture PDFs (plus the pre-listing
// report for pre-listing), stores them, uploads them to the customer's FieldRoutes Documents, and puts an email with
// the PDFs in the office@ Outlook Drafts folder for a CSR to review and send (Nathan 2026-12-03: drafts, never auto-send).
// Requires a signed-in Talent user. Sending the same client_ref again returns the saved one.
// Correct and re-issue (Nathan 2026-12-03): with revise_of + revise_reason, office/manager/admin updates a saved WDI in
// place (old version kept in revisions), and the PDFs are rebuilt marked REVISED with the inspector's saved signature.
// Request: POST the payload from app/src/lib/wdiSubmit.ts (buildWdiSubmission).
// Response: { id, number, revision, draft_to, draft_thread?, email_note?, fr_docs, fr_note? }
// The draft is a reply-all on the property's appointment-confirmation thread in office@ when one is found.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { findThread, lc, type Found } from './thread.ts';
import { COMPANY, renderMoisture, renderNpma, renderPhotos, renderReport, type Moisture, type Npma, type ReportDoc } from './forms.ts';
import { caption, ccGet, dayPhotos, findProject, photoUrl } from './companycam.ts';
import { loadBlockPhotos, withEducation } from './extras.ts';
import { listingParagraphs, pickTemplate, tmrBody, type ListingFacts } from './emails.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
type Db = ReturnType<typeof createClient>;

type Payload = {
  /** CompanyCam: a job link or id the inspector pasted (else found by address), and all photos instead of today's (Nathan 2026-12-15). */
  companycam?: { project?: string | null; all?: boolean } | null;
  client_ref: string; kind: 'prelisting' | 'buyer'; customer: Record<string, string | null>; inspected_on: string;
  inspector_license: string; ordered_by: 'buyer' | 'seller' | null;
  agent: { name: string | null; email: string | null; phone: string | null };
  fee: number; fee_note: string | null; npma: Npma; moisture: Moisture; report: ReportDoc | null;
  drawing?: ReportDoc | null; // buyer side: the inspector's drawing as its own PDF (Nathan 2026-12-15)
  answers: { point_key: string; answer: string; notes: string | null }[] | null;
  email_to: string[]; signature: string | null; app_draft?: Record<string, unknown>;
  price_sections?: string[] | null;   // report sections that show prices (Nathan 2026-12-11)
  listing_email?: ListingFacts | null; // what the report prices and explains, for the email wording (Nathan 2026-12-15)
  education?: string[];               // educational content attached after the pre-listing report (Nathan 2026-12-11)
  revise_of?: string; revise_reason?: string;   // office/manager/admin correcting a saved WDI
  condo?: boolean;                    // buyer side: leaves the warranty paragraph off the clear email (Nathan 2026-12-11)
};

const pngBytes = (dataUrl: string) => {
  const m = /^data:image\/png;base64,(.+)$/.exec(dataUrl ?? '');
  if (!m) throw new Error('Inspector signature is missing.');
  return Uint8Array.from(atob(m[1]), c => c.charCodeAt(0));
};
const b64 = (bytes: Uint8Array) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

// ---------- email (Microsoft 365 as office@, same as submit-proposal) ----------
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
type Att = { filename: string; bytes: Uint8Array };
const graphUrl = (from: string, path: string) => `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(from)}${path}`;
const fileAtt = (a: Att) => ({ '@odata.type': '#microsoft.graph.fileAttachment', name: a.filename, contentType: 'application/pdf', contentBytes: b64(a.bytes) });
/** Saves the email as a draft in the office@ mailbox. Nothing is sent: a CSR reviews it and presses Send.
 *  When the property's confirmation thread is found, the draft is a reply-all on it (keeps the thread together, with
 *  the earlier messages quoted below); otherwise it is a new email. */
async function draftEmail(to: string[], subject: string, html: string, attachments: Att[], street: string, agentEmails: string[]) {
  const from = Deno.env.get('MAIL_FROM');
  let token: string | null;
  try { token = await msToken(); } catch (e) { return { ok: false, note: (e as Error).message }; }
  if (!token || !from) return { ok: false, note: 'Email is not set up yet.' };
  const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const fail = async (r: Response, what: string) => {
    const body = await r.text().catch(() => '');
    console.error(what, r.status, body.slice(0, 300));
    return { ok: false, note: r.status === 403 ? 'The email draft could not be saved: Outlook needs the Mail.ReadWrite permission for the app. The office can email the PDFs from FieldRoutes for now.' : `The email draft could not be saved (${r.status}). The office can email the PDFs from FieldRoutes for now.` };
  };

  let thread: Found | null = null;
  try { thread = await findThread(token, from, street, agentEmails); } catch (e) { console.error('thread', (e as Error).message); }
  if (thread) {
    const r = await fetch(graphUrl(from, `/messages/${thread.id}/createReplyAll`), { method: 'POST', headers: auth, body: '{}' });
    if (r.ok) {
      const draft = await r.json() as { id: string; body?: { content?: string }; toRecipients?: { emailAddress: { address: string } }[]; ccRecipients?: { emailAddress: { address: string } }[] };
      const have = new Set([...(draft.toRecipients ?? []), ...(draft.ccRecipients ?? [])].map(x => lc(x.emailAddress?.address)));
      const toList = [...(draft.toRecipients ?? []), ...to.filter(a => !have.has(lc(a))).map(address => ({ emailAddress: { address } }))];
      const quoted = draft.body?.content ?? '';
      const merged = /<body[^>]*>/i.test(quoted) ? quoted.replace(/<body([^>]*)>/i, `<body$1>${html}`) : html + quoted;
      const u = await fetch(graphUrl(from, `/messages/${draft.id}`), { method: 'PATCH', headers: auth, body: JSON.stringify({ body: { contentType: 'HTML', content: merged }, toRecipients: toList }) });
      if (!u.ok) return fail(u, 'reply patch');
      for (const a of attachments) {
        const x = await fetch(graphUrl(from, `/messages/${draft.id}/attachments`), { method: 'POST', headers: auth, body: JSON.stringify(fileAtt(a)) });
        if (!x.ok) return fail(x, 'reply attach');
      }
      return { ok: true, id: draft.id, thread: thread.subject, note: undefined };
    }
    console.error('createReplyAll', r.status, (await r.text().catch(() => '')).slice(0, 200));   // fall through to a new email
  }

  // New email: create the draft, then add the PDFs one at a time (each request stays well under Graph's size limit).
  const r = await fetch(graphUrl(from, '/messages'), {
    method: 'POST', headers: auth,
    body: JSON.stringify({ subject, body: { contentType: 'HTML', content: html }, toRecipients: to.map(address => ({ emailAddress: { address } })) }),
  });
  if (!r.ok) return fail(r, 'draft');
  const d = await r.json().catch(() => ({})) as { id?: string };
  for (const a of attachments) {
    const x = await fetch(graphUrl(from, `/messages/${d.id}/attachments`), { method: 'POST', headers: auth, body: JSON.stringify(fileAtt(a)) });
    if (!x.ok) return fail(x, 'draft attach');
  }
  return { ok: true, id: String(d.id ?? ''), thread: null, note: undefined };
}

// ---------- FieldRoutes ----------
const frBase = () => { const s = Deno.env.get('FR_SUBDOMAIN'); return s ? `https://${s}.fieldroutes.com/api` : null; };
async function frUploadPdf(db: Db, wdiId: string, frCustomerId: string, pdf: Uint8Array, filename: string, description: string) {
  const fd = new FormData();
  fd.set('customerID', frCustomerId); fd.set('description', description); fd.set('showCustomer', '0'); fd.set('showTech', '0');
  fd.set('uploadFile', new Blob([pdf], { type: 'application/pdf' }), filename);
  fd.set('authenticationKey', Deno.env.get('FR_AUTH_KEY') ?? ''); fd.set('authenticationToken', Deno.env.get('FR_AUTH_TOKEN') ?? '');
  let r = await fetch(`${frBase()}/document/create`, { method: 'POST', body: fd });
  if ([502, 503, 504].includes(r.status)) { await new Promise(ok => setTimeout(ok, 2000)); r = await fetch(`${frBase()}/document/create`, { method: 'POST', body: fd }); }
  const text = await r.text();
  let data: Record<string, unknown> = {};
  try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 300) }; }
  const ok = r.ok && data.success !== false;
  const { params: _p, tokenUsage: _t, ...resp } = data;
  await db.from('fr_sync_log').insert({ wdi_id: wdiId, action: 'document_upload', request: { customerID: frCustomerId, description, filename, bytes: pdf.length }, response: { status: r.status, ...resp }, ok });
  if (!ok) throw new Error(`FieldRoutes upload failed (${r.status})`);
  return String(data.result ?? '');
}

/** True when the FieldRoutes customer has the generic flag "Condo/Not Eligible" (Nathan 2026-12-11). Read-only calls.
 *  null when it can't be told (then the inspector's Condo tick decides). Logs only flag ids and response shape. */
async function frCondo(db: Db, wdiId: string, frCustomerId: string): Promise<boolean | null> {
  const auth = { authenticationKey: Deno.env.get('FR_AUTH_KEY') ?? '', authenticationToken: Deno.env.get('FR_AUTH_TOKEN') ?? '' };
  const call = async (path: string, params: Record<string, string>) => {
    const r = await fetch(`${frBase()}/${path}`, { method: 'POST', body: new URLSearchParams({ ...params, ...auth }) });
    const d = await r.json().catch(() => ({})) as Record<string, unknown>;
    delete d.params; delete d.tokenUsage;
    return { status: r.status, d };
  };
  try {
    const f = await call('genericFlag/search', { includeData: '1' });
    const flags = (Array.isArray(f.d.genericFlags) ? f.d.genericFlags : []) as Record<string, unknown>[];
    const ids = flags.filter(x => /condo/i.test(`${x.code ?? ''} ${x.description ?? ''} ${x.name ?? ''}`)).map(x => String(x.genericFlagID ?? x.flagID ?? x.id ?? '')).filter(Boolean);
    const a = await call('genericFlagAssignment/search', { entityID: frCustomerId, type: 'customer', includeData: '1' });
    const text = JSON.stringify(a.d);
    const hit = ids.some(id => new RegExp(`"(genericFlagID|flagID)":"?${id}"?[,}]`).test(text));
    await db.from('fr_sync_log').insert({ wdi_id: wdiId, action: 'condo_flag_check', request: { customerID: frCustomerId },
      response: { flags_status: f.status, flag_keys: Object.keys(f.d), condo_flag_ids: ids, assign_status: a.status, assign_keys: Object.keys(a.d), assign_count: Number(a.d.count ?? -1), condo: hit }, ok: f.status === 200 && a.status === 200 });
    if (!ids.length || a.status !== 200) return null;
    return hit;
  } catch (e) { console.error('condo flag', (e as Error).message); return null; }
}

/** The Sentricon Buyer/Seller Activation form (Nathan, updated 12/1/26). Kept in storage; first use copies it from the repo. */
async function sentriconForm(db: Db): Promise<Uint8Array | null> {
  const path = 'forms/sentricon_buyer_seller.pdf';
  const have = await db.storage.from('proposals').download(path);
  if (have.data) return new Uint8Array(await have.data.arrayBuffer());
  const token = Deno.env.get('GITHUB_TOKEN');
  if (!token) return null;
  const r = await fetch(`https://api.github.com/repos/${Deno.env.get('GITHUB_REPO') || 'nbhf757/talenttermite'}/contents/docs/forms/Sentricon_RE_Buyer_Seller_Form_2026-12-01.pdf?ref=dev`,
    { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.raw', 'User-Agent': 'talent-app' } });
  if (!r.ok) return null;
  const bytes = new Uint8Array(await r.arrayBuffer());
  await db.storage.from('proposals').upload(path, bytes, { contentType: 'application/pdf', upsert: true });
  return bytes;
}

/** Email sentence about the pre-listing report; it only mentions prices the report actually shows (Nathan 2026-12-11).
 *  Older app versions send no price_sections: keep the old wording for them. */
function listingSentence(sections: unknown): string {
  const base = 'The pre-listing report lists what will need to be fixed for the WDI, borderline items that may come up at the buyer\'s inspection, and other things our inspector noticed';
  if (!Array.isArray(sections)) return `${base}, with our prices.`;
  const names: Record<string, string> = { must: 'the items that must be fixed', borderline: 'the borderline items', home: 'the items a home inspector may flag' };
  const got = sections.map(String).filter(k => k in names).map(k => names[k]);
  if (!got.length) return `${base}. Call us for prices on any of it.`;
  const list = got.length === 1 ? got[0] : `${got.slice(0, -1).join(', ')} and ${got[got.length - 1]}`;
  return `${base}. It shows our prices for ${list}; call us for prices on anything else.`;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: u } = await db.auth.getUser(jwt);
  if (!u?.user) return json({ error: 'Sign in again to send this inspection.' }, 401);
  const { data: me } = await db.from('profiles').select('id, full_name, active, role').eq('id', u.user.id).maybeSingle();
  if (!me?.active) return json({ error: 'Your login is not set up as a Talent user yet. Ask Nathan or John.' }, 403);

  let p: Payload;
  try { p = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
  if (!/^[0-9a-f-]{36}$/i.test(p.client_ref ?? '')) return json({ error: 'Missing client_ref' }, 400);
  if (!['prelisting', 'buyer'].includes(p.kind)) return json({ error: 'Pick pre-listing or buyer side.' }, 400);
  if (!p.inspector_license?.trim()) return json({ error: 'Enter your inspector license number.' }, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.inspected_on ?? '')) return json({ error: 'Bad inspection date.' }, 400);
  const emails = (p.email_to ?? []).filter(e => /^\S+@\S+\.\S+$/.test(e)).slice(0, 4);

  const revising = !!p.revise_of;
  type Orig = { id: string; number: number; customer_id: string; inspector_name: string; inspector_license: string; inspected_on: string; revision: number; revisions: Record<string, unknown>[];
    npma: unknown; moisture: unknown; report: unknown; answers: unknown; app_draft: unknown; pdf_paths: unknown; fr_document_ids: unknown; email_draft: unknown; agent_name: string | null; agent_email: string | null; fee: number };
  let orig: Orig | null = null;
  if (revising) {
    if (!['admin', 'manager', 'office'].includes(me.role)) return json({ error: 'Only the office, a manager or an admin can correct a saved WDI.' }, 403);
    if (!(p.revise_reason ?? '').trim()) return json({ error: 'Say what was corrected.' }, 400);
    const { data } = await db.from('wdi_inspections').select('*').eq('id', p.revise_of).maybeSingle();
    if (!data) return json({ error: 'That WDI was not found.' }, 404);
    orig = data as Orig;
    const again = (orig.revisions ?? []).find(r => r.client_ref === p.client_ref);
    if (again) return json({ id: orig.id, number: orig.number, revision: again.rev, draft_to: (orig.email_draft as { to?: string[] } | null)?.to ?? [], fr_docs: Object.keys(orig.fr_document_ids ?? {}).length, email_note: 'Already re-issued.' });
  } else {
    const { data: existing } = await db.from('wdi_inspections').select('id, number, email_draft, fr_document_ids').eq('client_ref', p.client_ref).maybeSingle();
    if (existing) return json({ id: existing.id, number: existing.number, draft_to: (existing.email_draft as { to?: string[] } | null)?.to ?? [], fr_docs: Object.keys(existing.fr_document_ids ?? {}).length, email_note: 'Already saved.' });
  }

  try {
    const c = p.customer;
    const cust = {
      fr_customer_id: c.fr_customer_id || null, first_name: c.first_name, last_name: c.last_name, company: c.company || null,
      phone: c.phone || null, email: c.email || null, address: c.address, city: c.city || null, state: c.state || 'VA', zip: c.zip || null,
      updated_at: new Date().toISOString(),
    };
    let customerId: string;
    const found = cust.fr_customer_id ? (await db.from('customers').select('id').eq('fr_customer_id', cust.fr_customer_id).maybeSingle()).data : null;
    if (orig && !found) { customerId = orig.customer_id; await db.from('customers').update(cust).eq('id', customerId).throwOnError(); }
    else if (found) { customerId = found.id; await db.from('customers').update(cust).eq('id', customerId).throwOnError(); }
    else customerId = (await db.from('customers').insert({ ...cust, created_by: me.id }).select('id').single().throwOnError()).data!.id;

    const fields = {
      kind: p.kind, customer_id: customerId, ordered_by: p.ordered_by,
      agent_name: p.agent?.name, agent_email: p.agent?.email, agent_phone: p.agent?.phone,
      fee: Number.isFinite(Number(p.fee)) ? Number(p.fee) : 110, fee_note: p.fee_note,
      npma: p.npma, moisture: p.moisture, report: p.kind === 'prelisting' ? p.report : null,
      answers: p.kind === 'prelisting' ? p.answers : null, app_draft: p.app_draft ?? null,
    };
    let id: string, number: number, rev = 0, sig: Uint8Array, inspector: string, license: string, inspectedOn: string;
    if (orig) {
      // Same report number; the inspector, license, inspection date and signature stay the inspector's.
      id = orig.id; number = orig.number; rev = (orig.revision ?? 0) + 1;
      inspector = orig.inspector_name; license = orig.inspector_license; inspectedOn = orig.inspected_on;
      const dl = await db.storage.from('proposals').download(`wdi/${number}/sig.png`);
      if (dl.error || !dl.data) throw new Error("The inspector's saved signature was not found, so this WDI can't be re-issued from the app.");
      sig = new Uint8Array(await dl.data.arrayBuffer());
      const prior = { npma: orig.npma, moisture: orig.moisture, report: orig.report, answers: orig.answers, app_draft: orig.app_draft, pdf_paths: orig.pdf_paths, fr_document_ids: orig.fr_document_ids, email_draft: orig.email_draft, agent_name: orig.agent_name, agent_email: orig.agent_email, fee: orig.fee };
      const entry = { rev, at: new Date().toISOString(), by: me.id, by_name: me.full_name, reason: p.revise_reason!.trim(), client_ref: p.client_ref, prior };
      await db.from('wdi_inspections').update({ ...fields, revision: rev, revised_at: entry.at, revisions: [...(orig.revisions ?? []), entry] }).eq('id', id).throwOnError();
    } else {
      sig = pngBytes(p.signature ?? '');
      inspector = me.full_name; license = p.inspector_license.trim(); inspectedOn = p.inspected_on;
      const { data: row } = await db.from('wdi_inspections').insert({
        ...fields, client_ref: p.client_ref, inspector_id: me.id, inspector_name: inspector, inspector_license: license, inspected_on: inspectedOn,
      }).select('id, number').single().throwOnError();
      id = row!.id as string; number = row!.number as number;
      // Keep the signature so the office can re-issue corrected reports later.
      await db.storage.from('proposals').upload(`wdi/${number}/sig.png`, sig, { contentType: 'image/png', upsert: true });
    }

    const today = new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York' });
    const revised = rev ? `REVISED ${today}${rev > 1 ? ` (revision ${rev})` : ''}` : undefined;
    const tag = rev ? '_Revised' + (rev > 1 ? rev : '') : '';
    const street = cust.address ?? '', cityLine = [cust.city, `${cust.state ?? ''} ${cust.zip ?? ''}`.trim()].filter(Boolean).join(', ');
    const info = { date: inspectedOn, property: [street, cityLine] as [string, string], inspector, license, fee: Number(p.fee) || 0, signature: sig, revised };
    const slug = street.replace(/[^\w]+/g, '_');
    const lbl = (s: string) => rev ? `${s} (revised ${today})` : s;
    const files: { key: string; filename: string; label: string; bytes: Uint8Array }[] = [
      { key: 'npma', filename: `WDI_${slug}${tag}.pdf`, label: lbl(`WDI (NPMA-33) report #${number}`), bytes: await renderNpma(p.npma, info) },
      { key: 'moisture', filename: `Moisture_Report_${slug}${tag}.pdf`, label: lbl(`Moisture report #${number}`), bytes: await renderMoisture(p.moisture, info) },
    ];
    if (p.kind === 'prelisting' && p.report) files.push({ key: 'report', filename: `Pre-Listing_Report_${slug}${tag}.pdf`, label: lbl(`Pre-listing report #${number}`), bytes: await withEducation(db, await renderReport(p.report, number, revised, await loadBlockPhotos(db, p.report.blocks)), 'Talent Pest Control', p.education) });
    if (p.kind === 'buyer' && p.drawing?.blocks?.length) files.push({ key: 'drawing', filename: `Drawing_${slug}${tag}.pdf`, label: lbl(`Inspection drawing #${number}`), bytes: await renderReport({ ...p.drawing, title: 'Inspection Drawing' }, number, revised) });

    // Photo report from CompanyCam: the job at this address, photos taken on the inspection day.
    const notes: string[] = [];
    let photoNote: string | undefined;
    const ccToken = Deno.env.get('COMPANYCAM_TOKEN');
    if (ccToken) {
      try {
        const get = ccGet(ccToken);
        const picked = /(\d{5,})/.exec(p.companycam?.project ?? '')?.[1];
        const proj = picked ? { id: picked } : await findProject(get, street, cust.city);
        if (!proj) photoNote = 'No CompanyCam job found for this address, so no photo report was attached. Paste the CompanyCam job link on the Report step to pick it.';
        else {
          const photos = await dayPhotos(get, proj.id, p.companycam?.all ? null : inspectedOn);
          const items: { bytes: Uint8Array; caption: string }[] = [];
          for (const ph of photos) {
            const url = photoUrl(ph); if (!url) continue;
            const r = await fetch(url);
            if (r.ok) items.push({ bytes: new Uint8Array(await r.arrayBuffer()), caption: caption(ph) });
          }
          if (!items.length) photoNote = p.companycam?.all ? 'That CompanyCam job has no photos, so no photo report was attached.' : `No CompanyCam photos from ${inspectedOn} at this address, so no photo report was attached.`;
          else {
            files.push({ key: 'photos', filename: `Photo_Report_${slug}${tag}.pdf`, label: lbl(`Photo report #${number} (${items.length} photos)`), bytes: await renderPhotos(items, { ...info }, number) });
            photoNote = `Photo report attached (${items.length} CompanyCam photos).`;
          }
        }
      } catch (e) { photoNote = `CompanyCam photos could not be added (${(e as Error).message}).`; }
    } else photoNote = 'CompanyCam is not connected yet, so no photo report was attached.';

    const paths: Record<string, string> = {};
    for (const f of files) {
      const path = rev ? `wdi/${number}/r${rev}/${f.key}.pdf` : `wdi/${number}/${f.key}.pdf`;
      const r = await db.storage.from('proposals').upload(path, f.bytes, { contentType: 'application/pdf', upsert: true });
      if (r.error) throw r.error;
      paths[f.key] = path;
    }
    await db.from('wdi_inspections').update({ pdf_paths: paths }).eq('id', id).throwOnError();

    // FieldRoutes (only when the customer is linked). Revised PDFs go next to the originals, which stay as the record.
    const frDocs: Record<string, string> = {};
    if (cust.fr_customer_id && frBase()) {
      for (const f of files) {
        try { frDocs[f.key] = await frUploadPdf(db, id, cust.fr_customer_id, f.bytes, f.filename, f.label); }
        catch (e) { notes.push((e as Error).message); }
      }
      await db.from('wdi_inspections').update({ fr_document_ids: frDocs }).eq('id', id);
    } else notes.push('Not linked to a FieldRoutes customer, so nothing was uploaded there.');

    // Email: a draft in office@ for a CSR to review and send (never sent automatically).
    let drafted: string[] = [], emailNote: string | undefined, replyTo: string | undefined;
    if (emails.length) {
      const pre = p.kind === 'prelisting';
      const what = pre ? 'pre-listing report, NPMA-33 WDI report and moisture report' : 'NPMA-33 WDI report and moisture report';
      const subject = (rev ? 'Revised: ' : '') + (pre ? `Pre-listing inspection: ${street}` : `WDI and moisture reports: ${street}`);
      const hello = p.agent?.name ? `Hi ${esc(p.agent.name.split(' ')[0])},` : 'Hello,';
      const where = `<strong>${esc(street)}${cityLine ? `, ${esc(cityLine)}` : ''}</strong>`;
      // Buyer side (TMR): Nathan's wording (2026-12-11). With findings, the latest open app proposal for this customer is attached.
      let tmr = '';
      const draftNotes: string[] = [];
      if (!pre && !rev) {
        const { data: prop } = await db.from('proposals').select('id, number, unsigned_pdf_path').eq('customer_id', customerId).in('status', ['sent', 'viewed'])
          .gte('created_at', new Date(Date.now() - 30 * 86400000).toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle();
        let sentricon = false;
        if (prop) {
          const { data: ls } = await db.from('proposal_lines').select('name').eq('proposal_id', prop.id);
          sentricon = (ls ?? []).some(l => /sentricon/i.test(String(l.name)));
        }
        const t = pickTemplate(p.npma, p.moisture, { sentricon });
        if (t !== 'clear' && prop?.unsigned_pdf_path) {
          const dl = await db.storage.from('proposals').download(String(prop.unsigned_pdf_path));
          if (dl.data) files.push({ key: 'proposal', filename: `Proposal_${prop.number}_${slug}.pdf`, label: `Proposal #${prop.number}`, bytes: new Uint8Array(await dl.data.arrayBuffer()) });
        }
        if (t !== 'clear') draftNotes.push(prop?.unsigned_pdf_path ? `Proposal #${prop.number} is attached to the draft.` : 'No open proposal for this customer in the app, so the CSR needs to attach it.');
        if (t === 'sentricon') {
          const form = await sentriconForm(db).catch(() => null);
          if (form) files.push({ key: 'sentricon_form', filename: 'Sentricon_Buyer_Seller_Activation_Form.pdf', label: 'Sentricon Buyer/Seller form', bytes: form });
          else draftNotes.push('Attach the Sentricon Buyer/Seller Activation form before sending.');
        }
        // Condo: the FieldRoutes generic flag "Condo/Not Eligible", or the inspector's tick when FieldRoutes can't say.
        const frFlag = t === 'clear' && cust.fr_customer_id && frBase() ? await frCondo(db, id, cust.fr_customer_id) : null;
        const condo = frFlag ?? !!p.condo;
        if (t === 'clear' && condo) draftNotes.push('Condo: the buyer\'s warranty paragraph was left out.');
        tmr = tmrBody(t, { condo, sentricon, blocksRepairs: !!(p.moisture as { blocksRepairs?: boolean }).blocksRepairs,
          repairBlocks: (p.moisture as { repair_blocks?: string | null }).repair_blocks ?? null });
      }
      const html = `<p>${hello}</p>` + (tmr ? tmr : rev
        ? `<p>Attached are the revised ${what} for ${where}, inspected ${esc(inspectedOn)} by ${esc(inspector)}. These replace the reports we sent earlier.</p>`
        : `<p>Attached are the ${what} for ${where}, inspected ${esc(inspectedOn)} by ${esc(inspector)}.</p>` +
          (pre ? (p.listing_email ? listingParagraphs(p.listing_email, (p.moisture as { repair_blocks?: string | null }).repair_blocks ?? null) : `<p>${listingSentence(p.price_sections)} We are glad to schedule any of the work before the home goes on the market.</p>`) : '')) +
        (tmr ? '' : `<p>The inspection fee is $${(Number(p.fee) || 0).toFixed(2)}, due at closing. Questions? Call us at ${COMPANY.phone}.</p>`) +
        `<p>Talent Pest Control<br>${COMPANY.street}, ${COMPANY.city}<br>${COMPANY.phone}</p>`;
      const r = await draftEmail(emails, subject, html, files.map(f => ({ filename: f.filename, bytes: f.bytes })), street, [p.agent?.email ?? '', ...emails]);
      if (r.ok) { drafted = emails; replyTo = r.thread ?? undefined; if (replyTo) emailNote = `The draft is a reply on the office@ thread "${replyTo}".`; await db.from('wdi_inspections').update({ email_draft: { to: emails, id: r.id, thread: r.thread, at: new Date().toISOString() } }).eq('id', id); }
      else emailNote = r.note;
      if (r.ok && draftNotes.length) emailNote = [emailNote, ...draftNotes].filter(Boolean).join(' ');
    }
    return json({ id, number, revision: rev, draft_to: drafted, draft_thread: replyTo, email_note: [emailNote, photoNote].filter(Boolean).join(' ') || undefined, fr_docs: Object.keys(frDocs).length, fr_note: notes.join(' ') || undefined });
  } catch (e) {
    const msg = (e as { message?: string }).message ?? String(e);
    console.error('submit-wdi', msg);
    return json({ error: `Could not send: ${msg.slice(0, 300)}` }, 500);
  }
});
