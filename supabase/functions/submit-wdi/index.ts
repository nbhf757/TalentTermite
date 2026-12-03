// Saves a WDI inspection from the app (Nathan 2026-12-03), makes the NPMA-33 and Moisture PDFs (plus the pre-listing
// report for pre-listing), stores them, uploads them to the customer's FieldRoutes Documents, and puts an email with
// the PDFs in the office@ Outlook Drafts folder for a CSR to review and send (Nathan 2026-12-03: drafts, never auto-send).
// Requires a signed-in Talent user. Sending the same client_ref again returns the saved one; updated reports after
// treatment are done by the office for now.
// Request: POST the payload from app/src/lib/wdiSubmit.ts (buildWdiSubmission).
// Response: { id, number, draft_to, draft_thread?, email_note?, fr_docs, fr_note? }
// The draft is a reply-all on the property's appointment-confirmation thread in office@ when one is found.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { findThread, lc, type Found } from './thread.ts';
import { COMPANY, renderMoisture, renderNpma, renderReport, type Moisture, type Npma, type ReportDoc } from './forms.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
type Db = ReturnType<typeof createClient>;

type Payload = {
  client_ref: string; kind: 'prelisting' | 'buyer'; customer: Record<string, string | null>; inspected_on: string;
  inspector_license: string; ordered_by: 'buyer' | 'seller' | null;
  agent: { name: string | null; email: string | null; phone: string | null };
  fee: number; fee_note: string | null; npma: Npma; moisture: Moisture; report: ReportDoc | null;
  answers: { point_key: string; answer: string; notes: string | null }[] | null;
  email_to: string[]; signature: string | null; app_draft?: Record<string, unknown>;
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

  const r = await fetch(graphUrl(from, '/messages'), {
    method: 'POST', headers: auth,
    body: JSON.stringify({ subject, body: { contentType: 'HTML', content: html }, toRecipients: to.map(address => ({ emailAddress: { address } })), attachments: attachments.map(fileAtt) }),
  });
  if (r.ok) { const d = await r.json().catch(() => ({})); return { ok: true, id: String(d.id ?? ''), thread: null, note: undefined }; }
  return fail(r, 'draft');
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

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: u } = await db.auth.getUser(jwt);
  if (!u?.user) return json({ error: 'Sign in again to send this inspection.' }, 401);
  const { data: me } = await db.from('profiles').select('id, full_name, active').eq('id', u.user.id).maybeSingle();
  if (!me?.active) return json({ error: 'Your login is not set up as a Talent user yet. Ask Nathan or John.' }, 403);

  let p: Payload;
  try { p = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
  if (!/^[0-9a-f-]{36}$/i.test(p.client_ref ?? '')) return json({ error: 'Missing client_ref' }, 400);
  if (!['prelisting', 'buyer'].includes(p.kind)) return json({ error: 'Pick pre-listing or buyer side.' }, 400);
  if (!p.inspector_license?.trim()) return json({ error: 'Enter your inspector license number.' }, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.inspected_on ?? '')) return json({ error: 'Bad inspection date.' }, 400);
  const emails = (p.email_to ?? []).filter(e => /^\S+@\S+\.\S+$/.test(e)).slice(0, 4);

  const { data: existing } = await db.from('wdi_inspections').select('id, number, email_draft, fr_document_ids').eq('client_ref', p.client_ref).maybeSingle();
  if (existing) return json({ id: existing.id, number: existing.number, draft_to: (existing.email_draft as { to?: string[] } | null)?.to ?? [], fr_docs: Object.keys(existing.fr_document_ids ?? {}).length, email_note: 'Already saved.' });

  try {
    const sig = pngBytes(p.signature ?? '');
    const c = p.customer;
    const cust = {
      fr_customer_id: c.fr_customer_id || null, first_name: c.first_name, last_name: c.last_name, company: c.company || null,
      phone: c.phone || null, email: c.email || null, address: c.address, city: c.city || null, state: c.state || 'VA', zip: c.zip || null,
      updated_at: new Date().toISOString(),
    };
    let customerId: string;
    const found = cust.fr_customer_id ? (await db.from('customers').select('id').eq('fr_customer_id', cust.fr_customer_id).maybeSingle()).data : null;
    if (found) { customerId = found.id; await db.from('customers').update(cust).eq('id', customerId).throwOnError(); }
    else customerId = (await db.from('customers').insert({ ...cust, created_by: me.id }).select('id').single().throwOnError()).data!.id;

    const { data: row } = await db.from('wdi_inspections').insert({
      client_ref: p.client_ref, kind: p.kind, customer_id: customerId, inspector_id: me.id, inspector_name: me.full_name,
      inspector_license: p.inspector_license.trim(), inspected_on: p.inspected_on, ordered_by: p.ordered_by,
      agent_name: p.agent?.name, agent_email: p.agent?.email, agent_phone: p.agent?.phone,
      fee: Number.isFinite(Number(p.fee)) ? Number(p.fee) : 110, fee_note: p.fee_note,
      npma: p.npma, moisture: p.moisture, report: p.kind === 'prelisting' ? p.report : null,
      answers: p.kind === 'prelisting' ? p.answers : null, app_draft: p.app_draft ?? null,
    }).select('id, number').single().throwOnError();
    const id = row!.id as string, number = row!.number as number;

    const street = cust.address ?? '', cityLine = [cust.city, `${cust.state ?? ''} ${cust.zip ?? ''}`.trim()].filter(Boolean).join(', ');
    const info = { date: p.inspected_on, property: [street, cityLine] as [string, string], inspector: me.full_name, license: p.inspector_license.trim(), fee: Number(p.fee) || 0, signature: sig };
    const files: { key: string; filename: string; label: string; bytes: Uint8Array }[] = [
      { key: 'npma', filename: `WDI_${street.replace(/[^\w]+/g, '_')}.pdf`, label: `WDI (NPMA-33) report #${number}`, bytes: await renderNpma(p.npma, info) },
      { key: 'moisture', filename: `Moisture_Report_${street.replace(/[^\w]+/g, '_')}.pdf`, label: `Moisture report #${number}`, bytes: await renderMoisture(p.moisture, info) },
    ];
    if (p.kind === 'prelisting' && p.report) files.push({ key: 'report', filename: `Pre-Listing_Report_${street.replace(/[^\w]+/g, '_')}.pdf`, label: `Pre-listing report #${number}`, bytes: await renderReport(p.report, number) });

    const paths: Record<string, string> = {};
    for (const f of files) {
      const path = `wdi/${number}/${f.key}.pdf`;
      const r = await db.storage.from('proposals').upload(path, f.bytes, { contentType: 'application/pdf', upsert: true });
      if (r.error) throw r.error;
      paths[f.key] = path;
    }
    await db.from('wdi_inspections').update({ pdf_paths: paths }).eq('id', id).throwOnError();

    // FieldRoutes (only when the customer is linked)
    const frDocs: Record<string, string> = {}; const notes: string[] = [];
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
      const subject = pre ? `Pre-listing inspection: ${street}` : `WDI and moisture reports: ${street}`;
      const hello = p.agent?.name ? `Hi ${esc(p.agent.name.split(' ')[0])},` : 'Hello,';
      const html = `<p>${hello}</p><p>Attached are the ${pre ? 'pre-listing report, NPMA-33 WDI report and moisture report' : 'NPMA-33 WDI report and moisture report'} for <strong>${esc(street)}${cityLine ? `, ${esc(cityLine)}` : ''}</strong>, inspected ${esc(p.inspected_on)} by ${esc(me.full_name)}.</p>` +
        (pre ? '<p>The pre-listing report lists what will need to be fixed for the WDI, borderline items that may come up at the buyer\'s inspection, and other things our inspector noticed, with our prices. We are glad to schedule any of the work before the home goes on the market.</p>' : '') +
        `<p>The inspection fee is $${(Number(p.fee) || 0).toFixed(2)}, due at closing. Questions? Call us at ${COMPANY.phone}.</p><p>Talent Pest Control<br>${COMPANY.street}, ${COMPANY.city}<br>${COMPANY.phone}</p>`;
      const r = await draftEmail(emails, subject, html, files.map(f => ({ filename: f.filename, bytes: f.bytes })), street, [p.agent?.email ?? '', ...emails]);
      if (r.ok) { drafted = emails; replyTo = r.thread ?? undefined; if (replyTo) emailNote = `The draft is a reply on the office@ thread "${replyTo}".`; await db.from('wdi_inspections').update({ email_draft: { to: emails, id: r.id, thread: r.thread, at: new Date().toISOString() } }).eq('id', id); }
      else emailNote = r.note;
    }
    return json({ id, number, draft_to: drafted, draft_thread: replyTo, email_note: emailNote, fr_docs: Object.keys(frDocs).length, fr_note: notes.join(' ') || undefined });
  } catch (e) {
    const msg = (e as { message?: string }).message ?? String(e);
    console.error('submit-wdi', msg);
    return json({ error: `Could not send: ${msg.slice(0, 300)}` }, 500);
  }
});
