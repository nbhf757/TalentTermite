// The two jobs behind follow-ups. draftAll writes drafts and cannot send: it is never given a mail sender.
// sendOne is the only path to a customer, and it starts with a signed-in person's tap. Outside calls come in as deps so both are tested.
import { bodyFrom, choose, draftProblems, dueFor, emailHtml, factsOf, isAutoReply, liveOffer, pausedByReply, personName, promptFor, sendProblem,
  type Due, type Prop, type Settings, type Touch } from './logic.ts';

export type FollowUp = { id: string; proposal_id: string; status: string; kind: string; subject: string; body: string; drafted_at: string };
export type Draft = { subject: string; message: string; facts_used: string[] };
export type NewDraft = { proposal_id: string; kind: string; reason: string; subject: string; body: string; ai_subject: string; ai_body: string; note: string | null; model: string; usage: unknown };
export type Store = {
  settings(): Promise<Settings>;
  openProposals(): Promise<Prop[]>;
  signedJobs(): Promise<Set<string>>;
  touches(): Promise<(Touch & { id: string })[]>;
  addDraft(d: NewDraft): Promise<void>;
  closeDraft(id: string, status: 'expired' | 'stopped', why: string): Promise<void>;
  /** A Send that never finished: the email may have gone out, so it counts as sent and is never tried again. */
  settle(id: string): Promise<void>;
  markReplied(proposalId: string, at: string): Promise<void>;
};
export type Reply = { at: string; subject: string };
/** Messages from this address in office@ since then. Throws when the mailbox can't be read. */
export type RepliesFrom = (email: string, since: string) => Promise<Reply[]>;
export type Ai = (prompt: string, fix: string | null) => Promise<{ draft: Draft; model: string; usage: unknown }>;

/** A draft older than this is written again, so it never reads stale. */
export const DRAFT_DAYS = 5;

export async function customerReply(p: Prop, replies: RepliesFrom): Promise<string | null> {
  const since = p.followups_since ?? p.sent_at;
  if (!since) return null;
  const r = (await replies(p.email, since)).filter(x => !isAutoReply(x.subject)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  return r?.at ?? null;
}

/** One draft, checked. A draft that breaks a rule gets one more try with the reason; still wrong = none today. */
export async function writeDraft(p: Prop, due: Due, touchNumber: number, ai: Ai): Promise<{ d: NewDraft } | { problems: string[] }> {
  const facts = factsOf(p), prompt = promptFor(p, due, touchNumber, p.total >= 2000);
  let problems: string[] = [];
  for (let i = 0; i < 2; i++) {
    const r = await ai(prompt, i ? problems.join('; ') : null);
    problems = draftProblems(r.draft, facts);
    if (problems.length) continue;
    const subject = r.draft.subject.trim(), body = bodyFrom(p, r.draft.message);
    const note = personName(p.first_name, p.last_name) ? null : 'No person\'s name on this one, so it says "Hello". It may go to an agent or a business. Check who it is for.';
    return { d: { proposal_id: p.id, kind: due.kind, reason: due.reason, subject, body, ai_subject: subject, ai_body: body, note, model: r.model, usage: r.usage } };
  }
  return { problems };
}

export type RunOpts = { dry?: boolean; numbers?: number[] };
export async function draftAll(store: Store, replies: RepliesFrom, ai: Ai, now: Date, o: RunOpts = {}) {
  const s = await store.settings();
  if (!s.on && !o.dry) return { off: true, drafted: 0, replied: 0, dropped: 0, notes: [] as string[], drafts: [] as (NewDraft & { number: number })[] };
  const today = now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const notes: string[] = [], drafts: (NewDraft & { number: number })[] = [];
  let props = await store.openProposals(), replied = 0, dropped = 0, drafted = 0;
  const all = await store.touches();
  const touchesOf = (id: string) => all.filter(t => t.proposal_id === id);

  const unknown = new Set<string>(); // the mailbox could not be read: no new draft today

  // 1. Who wrote back? They come off the list before anything is drafted. Only ask about ones a follow-up could go to.
  for (const p of props) {
    if (p.followups_off || pausedByReply(p) || !p.email) continue;
    try {
      const at = await customerReply(p, replies);
      // A date the rep set after the reply is the rep's answer to it ("call me in 30 days").
      if (at && !(p.follow_up_on && p.follow_up_set_at && Date.parse(p.follow_up_set_at) > Date.parse(at))) {
        p.customer_replied_at = at; replied++;
        if (!o.dry) await store.markReplied(p.id, at);
      }
    } catch (e) { notes.push(`#${p.number}: could not check for a reply, so no draft (${(e as Error).message})`); unknown.add(p.id); }
  }

  // 2. Drafts still waiting: keep, drop, or write again.
  const waiting = new Set<string>();
  for (const t of all.filter(x => x.status === 'ready' || x.status === 'sending')) {
    const p = props.find(x => x.id === t.proposal_id);
    if (t.status === 'sending') {
      if (!o.dry && t.acted_at && now.getTime() - Date.parse(t.acted_at) > 3_600_000) { await store.settle(t.id); t.status = 'unsure'; }
      waiting.add(t.proposal_id); continue;
    }
    if (!p || !dueFor(p, touchesOf(p.id), today, s.cadence)) { dropped++; if (!o.dry) await store.closeDraft(t.id, 'stopped', 'no longer due'); }
    else if (now.getTime() - Date.parse(t.drafted_at) > DRAFT_DAYS * 86_400_000) { if (!o.dry) await store.closeDraft(t.id, 'expired', 'written again'); }
    else waiting.add(t.proposal_id);
  }

  // 3. Write today's.
  props = props.filter(p => !unknown.has(p.id));
  if (o.numbers) props = props.filter(p => o.numbers!.includes(p.number));
  const signed = await store.signedJobs();
  const picks = o.numbers && o.dry
    ? props.map(p => ({ p, due: dueFor(p, touchesOf(p.id), today, s.cadence) ?? { kind: 'age' as const, reason: 'Preview' } }))
    : choose(props, touchesOf, waiting, signed, today, s);
  for (const { p, due } of picks) {
    try {
      const n = touchesOf(p.id).filter(t => ['sent', 'unsure'].includes(t.status)).length + 1;
      const r = await writeDraft(p, due, n, ai);
      if ('problems' in r) { notes.push(`#${p.number}: no draft, it ${r.problems.join('; ')}`); continue; }
      if (!o.dry) await store.addDraft(r.d);
      drafted++; if (o.dry) drafts.push({ number: p.number, ...r.d });
    } catch (e) { notes.push(`#${p.number}: ${(e as Error).message}`); }
  }
  return { off: false, drafted, replied, dropped, notes, drafts };
}

export type Me = { id: string; role: string | null };
export type SendReq = { id: string; subject: string; body: string; to: string };
export type SendStore = {
  settings(): Promise<Settings>;
  get(id: string): Promise<{ f: FollowUp; p: Prop } | null>;
  /** ready -> sending, only if it is still ready. False = someone else got it. */
  claim(id: string, me: string): Promise<boolean>;
  release(id: string): Promise<void>;
  finish(id: string, status: 'sent' | 'unsure', x: { subject: string; body: string; to: string }): Promise<void>;
  setLink(p: Prop, hash: string, expires: string, to: string): Promise<boolean>;
  restoreLink(p: Prop, hash: string): Promise<void>;
  afterSend(p: Prop, to: string): Promise<void>;
  skip(id: string, me: string): Promise<boolean>;
  markReplied(proposalId: string, at: string): Promise<void>;
};
export type Mail = { to: string; replyTo: string[]; subject: string; html: string };
/** 'refused' = the mail server said no, nothing went out. 'unsure' = the connection dropped and it may have gone out. */
export type SendMail = (m: Mail) => Promise<'sent' | 'refused' | 'unsure'>;
type Out = { status: number; body: Record<string, unknown> };
const no = (status: number, error: string): Out => ({ status, body: { error } });
const may = (me: Me, p: Prop) => p.rep_id === me.id || ['office', 'manager', 'admin'].includes(me.role ?? '');

export async function skipOne(store: SendStore, me: Me, id: string): Promise<Out> {
  const row = await store.get(id);
  if (!row || !may(me, row.p)) return no(404, 'That follow-up is not here anymore. Refresh the list.');
  return await store.skip(id, me.id) ? { status: 200, body: { ok: true } } : no(409, 'That follow-up was already handled. Refresh the list.');
}

export async function sendOne(d: { store: SendStore; replies: RepliesFrom; mail: SendMail; newLink: () => Promise<{ url: string; hash: string }>; office: string; now: Date }, me: Me, b: SendReq): Promise<Out> {
  const s = await d.store.settings();
  if (!s.on) return no(409, 'Follow-ups are not turned on.');
  const row = await d.store.get(b.id);
  if (!row || !may(me, row.p)) return no(404, 'That follow-up is not here anymore. Refresh the list.');
  const { f, p } = row;
  if (f.status !== 'ready') return no(409, 'That follow-up was already handled. Refresh the list.');
  if (!['sent', 'viewed'].includes(p.status)) return no(409, `#${p.number} is ${p.status}, so nothing was sent.`);
  if (p.followups_off || pausedByReply(p)) return no(409, 'Follow-ups are stopped for this customer. Nothing was sent.');
  const to = b.to.trim(), subject = b.subject.trim(), body = b.body.trim();
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to)) return no(400, 'Check the customer\'s email address.');
  const bad = sendProblem(subject, body, p.discount_pct);
  if (bad) return no(400, bad);
  // The customer may have answered since this morning.
  let at: string | null;
  try { at = await customerReply({ ...p, email: to }, d.replies); }
  catch { return no(503, 'Could not check whether the customer already replied, so nothing was sent. Try again in a minute.'); }
  if (at && !(p.follow_up_on && p.follow_up_set_at && Date.parse(p.follow_up_set_at) > Date.parse(at))) {
    await d.store.markReplied(p.id, at);
    return no(409, 'This customer already wrote back to office@, so nothing was sent. Check that email first.');
  }
  if (!await d.store.claim(f.id, me.id)) return no(409, 'That follow-up was already handled. Refresh the list.');

  let link: { url: string; hash: string } | null = null, result: 'sent' | 'refused' | 'unsure' = 'refused';
  const expires = new Date(d.now.getTime() + 30 * 86_400_000);
  try {
    link = await d.newLink();
    // Only while it is still unsigned: this also stops a send that races the customer's signature.
    if (!await d.store.setLink(p, link.hash, expires.toISOString(), to)) { await d.store.release(f.id); return no(409, `#${p.number} was just signed or changed, so nothing was sent.`); }
    const brand = p.doc?.brand ?? 'Talent';
    result = await d.mail({ to, replyTo: [...new Set([p.rep_email, d.office].filter(Boolean))], subject,
      html: emailHtml({ body, offer: liveOffer(s.offer, d.now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' })), link: link.url,
        until: expires.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric' }), rep: p.rep || brand, brand,
        phone: p.doc?.company?.phone ?? '', address: p.doc?.company?.address ?? '' }) });
  } catch (e) { console.error('follow-up send', (e as Error).message); }
  if (result === 'refused') {
    if (link) await d.store.restoreLink(p, link.hash);
    await d.store.release(f.id);
    return no(502, 'The email did not go out. Try again.');
  }
  await d.store.finish(f.id, result, { subject, body, to });
  await d.store.afterSend(p, to);
  return { status: 200, body: { ok: true, to, unsure: result === 'unsure' } };
}
