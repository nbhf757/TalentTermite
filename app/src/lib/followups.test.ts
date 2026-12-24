import { describe, expect, it } from 'vitest';
import { draftAll, sendOne, skipOne, type Ai, type Draft, type FollowUp, type Mail, type NewDraft, type SendStore, type Store } from '../../../supabase/functions/proposal-followups/core';
import { bodyFrom, choose, draftProblems, dueFor, emailHtml, factsOf, isAutoReply, liveOffer, personName, promptFor, readSettings, sendProblem, type Prop, type Settings, type Touch } from '../../../supabase/functions/proposal-followups/logic';

const doc = { brand: 'Talent Foundation Solutions', company: { phone: '(757) 555-0100', address: '1 Test Dr, Virginia Beach, VA' }, blocks: [
  { kind: 'p', text: 'Thank you for letting us inspect your home.' },
  { kind: 'h', text: 'Inspection Findings' }, { kind: 'li', text: 'Fungus present' },
  { kind: 'h', text: "Inspector's Notes" }, { kind: 'p', text: 'Cracked beam in the front crawlspace section.' },
  { kind: 'h', text: 'Recommended Solutions' }, { kind: 'sub', text: 'Structural Repair Package' }, { kind: 'li', text: 'Replace the damaged beam with new treated lumber (qty 1).' },
  { kind: 'row', text: 'Total Investment' }, { kind: 'h', text: 'Payment' }, { kind: 'p', text: 'Not chosen' },
] };
const prop = (o: Partial<Prop> = {}): Prop => ({
  id: 'p1', number: 101, status: 'sent', total: 5000, brand: 'talent_foundation', discount_pct: 0,
  sent_at: '2026-12-20T15:00:00Z', sign_emailed_at: '2026-12-20T15:00:00Z', last_resent_at: null, view_seconds: 0, last_viewed_at: null,
  follow_up_on: null, follow_up_note: null, follow_up_set_at: null, followups_off: false, customer_replied_at: null, followups_since: null,
  sign_token_hash: 'old', sign_expires_at: '2027-01-19T15:00:00Z', customer_id: 'c1', first_name: 'Pat', last_name: 'Sample', company: '', email: 'pat@example.com', address: '12 Oak St',
  rep_id: 'rep1', rep: 'Tina Rep', rep_email: 'tina@example.org', doc, ...o });
const touch = (o: Partial<Touch>): Touch => ({ proposal_id: 'p1', status: 'sent', kind: 'age', drafted_at: '2026-12-21T12:00:00Z', acted_at: '2026-12-21T15:00:00Z', ...o });
const C = [3, 7, 14, 30];
const S: Settings = { on: true, cadence: C, per_rep: 8, offer: null };
const good: Draft = { subject: 'The beam in your crawl space', facts_used: ['Cracked beam in the front crawlspace section.'],
  message: 'I wanted to follow up on the cracked beam we found in the front section of your crawl space. The plan is to replace it with new treated lumber so the floor above has solid support again. Would it help to go over the plan by phone?' };

describe('which proposals are due', () => {
  it('waits 3 days, then 7, 14 and 30 after the last contact, then stops', () => {
    expect(dueFor(prop(), [], '2026-12-22', C)).toBeNull();
    expect(dueFor(prop(), [], '2026-12-23', C)?.kind).toBe('age');
    const t = [touch({ acted_at: '2026-12-23T15:00:00Z' })];
    expect(dueFor(prop(), t, '2026-12-29', C)).toBeNull();
    expect(dueFor(prop(), t, '2026-12-30', C)?.kind).toBe('age');
    const four = [1, 2, 3, 4].map(() => touch({ acted_at: '2026-12-23T15:00:00Z' }));
    expect(dueFor(prop(), four, '2027-06-01', C)).toBeNull();
  });
  it('counts a skip as a turn, but not a dropped or expired draft', () => {
    expect(dueFor(prop(), [touch({ status: 'skipped', acted_at: '2026-12-23T15:00:00Z' })], '2026-12-26', C)).toBeNull();
    expect(dueFor(prop(), [touch({ status: 'stopped' }), touch({ status: 'expired' })], '2026-12-23', C)?.kind).toBe('age');
  });
  it('the rep\'s date wins: nothing before it, due on it, even after four', () => {
    const p = prop({ follow_up_on: '2027-01-20', follow_up_set_at: '2026-12-21T10:00:00Z' });
    expect(dueFor(p, [], '2027-01-19', C)).toBeNull();
    expect(dueFor(p, [1, 2, 3, 4].map(() => touch({})), '2027-01-20', C)?.kind).toBe('date');
  });
  it('moves up after a real look, not a mail scanner', () => {
    const v = { last_viewed_at: '2026-12-21T18:00:00Z' };
    expect(dueFor(prop({ ...v, view_seconds: 200 }), [], '2026-12-22', C)?.kind).toBe('opened');
    expect(dueFor(prop({ ...v, view_seconds: 23 }), [], '2026-12-22', C)).toBeNull();
  });
  it('stops on signed, lost, void, stopped, a reply, no email and our own addresses', () => {
    for (const status of ['signed', 'lost', 'void']) expect(dueFor(prop({ status }), [], '2027-01-20', C)).toBeNull();
    expect(dueFor(prop({ followups_off: true }), [], '2027-01-20', C)).toBeNull();
    expect(dueFor(prop({ customer_replied_at: '2026-12-21T00:00:00Z' }), [], '2027-01-20', C)).toBeNull();
    expect(dueFor(prop({ email: '' }), [], '2027-01-20', C)).toBeNull();
    expect(dueFor(prop({ email: 'x@talenttermite.com' }), [], '2027-01-20', C)).toBeNull();
  });
  it('a date set after the reply starts it again on that date', () => {
    const p = prop({ customer_replied_at: '2026-12-21T00:00:00Z', follow_up_on: '2027-01-20', follow_up_set_at: '2026-12-22T00:00:00Z' });
    expect(dueFor(p, [], '2027-01-20', C)?.kind).toBe('date');
    expect(dueFor({ ...p, follow_up_set_at: '2026-12-20T00:00:00Z' }, [], '2027-01-20', C)).toBeNull();
  });
  it('one email per house, none when another version was signed, and a cap per rep', () => {
    const a = prop(), b = prop({ id: 'p2', number: 102, total: 9000 }), other = prop({ id: 'p3', number: 103, address: '99 Elm St' });
    const pick = (signed: string[] = [], waiting: string[] = [], s = S) => choose([a, b, other], () => [], new Set(waiting), new Set(signed), '2026-12-24', s).map(x => x.p.number);
    expect(pick()).toEqual([102, 103]);
    expect(pick(['pat@example.com|12oakst'])).toEqual([103]);
    expect(pick([], ['p1'])).toEqual([103]);
    expect(pick([], [], { ...S, per_rep: 1 })).toEqual([102]);
  });
});

describe('what the AI reads and may write', () => {
  it('reads findings, notes and work; never price, last name, address or email', () => {
    const t = promptFor(prop(), { kind: 'age', reason: '' }, 1, false);
    expect(factsOf(prop())).toContain('Cracked beam');
    for (const x of ['Sample', 'Oak St', 'example.com', 'Total Investment', '5000', 'Not chosen']) expect(t).not.toContain(x);
  });
  it('accepts a plain message and refuses the rest', () => {
    const f = factsOf(prop());
    expect(draftProblems(good, f)).toEqual([]);
    const bad = (m: string) => draftProblems({ ...good, message: `${good.message} ${m}` }, f);
    for (const m of ['We can take 5% off.', 'There is a special this month.', 'The check-up is free.', 'It is $4,000.', 'Prices will go up.', 'Mold is a health risk.', 'I saw you opened it.', 'This is dangerous.', 'Act now', 'Thanks!'])
      expect(bad(m), m).not.toEqual([]);
    expect(bad('Feel free to call. We can deal with the fungus too.')).toEqual([]);
    expect(draftProblems({ ...good, facts_used: ['Termites in the garage'] }, f)[0]).toContain('not in the proposal');
    expect(draftProblems({ ...good, facts_used: [] }, f)).not.toEqual([]);
  });
  it('greets people, not addresses or businesses', () => {
    expect(personName('Pat', 'Sample')).toBe('Pat');
    expect(personName('23451', '12 Oak St')).toBeNull();
    expect(personName('Harbor Youth', 'Services')).toBeNull();
    expect(bodyFrom(prop({ first_name: '23451' }), 'x')).toMatch(/^Hello,/);
  });
  it('blocks a discount the rep types unless it is on the proposal', () => {
    const say = (m: string, pct = 0) => sendProblem('Your proposal', `Hi Pat, just checking in. ${m}`, pct);
    for (const m of ['I can do 10% off.', 'I can knock $500 off.', 'I will give you a discount.', 'We can lower the price.', 'We will throw in a free dehumidifier.', 'We can waive the permit fee.', '$300 off if you sign.']) expect(say(m), m).toContain('discount');
    for (const m of ['Feel free to call.', 'Your humidity was 70%.', 'The total is $5,000.', 'I turned off the pump.']) expect(say(m), m).toBeNull();
    expect(say('It includes your 10% military discount.', 10)).toBeNull();
    expect(say('I can make it 15% off.', 10)).toContain('discount');
    expect(say('There is mold.')).toContain('fungus');
  });
  it('adds only an approved offer, only until its last day', () => {
    const o = { text: 'Approved offer.', until: '2027-01-15' };
    expect(liveOffer(o, '2027-01-15')).toBe('Approved offer.');
    expect(liveOffer(o, '2027-01-16')).toBeNull();
    expect(readSettings(undefined)).toEqual({ on: false, cadence: C, per_rep: 8, offer: null });
  });
  it('escapes the message and says how to stop', () => {
    const h = emailHtml({ body: 'Hi <b>Pat</b>,\n\nLine', offer: null, link: 'https://x/?sign=t', until: 'January 23', rep: 'Tina Rep', brand: 'Talent', phone: '1', address: 'A' });
    expect(h).toContain('&lt;b&gt;Pat'); expect(h).toContain('no thanks'); expect(h).toContain('https://x/?sign=t');
  });
  it('an out-of-office is not a reply', () => {
    expect(isAutoReply('Automatic reply: your proposal')).toBe(true);
    expect(isAutoReply('Re: your proposal')).toBe(false);
  });
});

const now = new Date('2026-12-24T12:20:00Z');
function morning(props: Prop[], touches: (Touch & { id: string })[] = [], s: Settings = S) {
  const added: NewDraft[] = [], closed: string[] = [], replied: string[] = [], settled: string[] = [];
  const store: Store = { settings: async () => s, openProposals: async () => props, signedJobs: async () => new Set(), touches: async () => touches,
    addDraft: async d => { added.push(d); }, closeDraft: async (id, st) => { closed.push(`${id}:${st}`); }, settle: async id => { settled.push(id); }, markReplied: async id => { replied.push(id); } };
  return { store, added, closed, replied, settled };
}
const ai: Ai = async () => ({ draft: good, model: 'm', usage: null });
const none = async () => [];

describe('the morning run', () => {
  it('does nothing while switched off', async () => {
    const m = morning([prop()], [], { ...S, on: false });
    expect((await draftAll(m.store, none, ai, now)).off).toBe(true);
    expect(m.added).toEqual([]);
  });
  it('saves a draft that waits for the rep', async () => {
    const m = morning([prop()]);
    expect((await draftAll(m.store, none, ai, now)).drafted).toBe(1);
    expect(m.added[0].body).toMatch(/^Hi Pat,\n\nI wanted/);
  });
  it('a preview saves nothing', async () => {
    const m = morning([prop()]);
    expect((await draftAll(m.store, none, ai, now, { dry: true })).drafts).toHaveLength(1);
    expect(m.added).toEqual([]);
  });
  it('a customer who wrote back gets no draft; an out-of-office does', async () => {
    const m = morning([prop()]);
    await draftAll(m.store, async () => [{ at: '2026-12-22T00:00:00Z', subject: 'Re: proposal' }], ai, now);
    expect(m.replied).toEqual(['p1']); expect(m.added).toEqual([]);
    const n = morning([prop()]);
    await draftAll(n.store, async () => [{ at: '2026-12-22T00:00:00Z', subject: 'Automatic reply: x' }], ai, now);
    expect(n.added).toHaveLength(1);
  });
  it('mailbox down: no new draft, and a waiting one is left alone', async () => {
    const down = async () => { throw new Error('503'); };
    const m = morning([prop()]);
    expect((await draftAll(m.store, down, ai, now)).notes[0]).toContain('#101');
    expect(m.added).toEqual([]);
    const w = morning([prop()], [{ id: 't1', ...touch({ status: 'ready', acted_at: null, drafted_at: '2026-12-23T12:00:00Z' }) }]);
    await draftAll(w.store, down, ai, now);
    expect(w.closed).toEqual([]);
  });
  it('tries once more when a draft breaks a rule, then gives up', async () => {
    const fixes: (string | null)[] = [], m = morning([prop()]);
    const bad: Ai = async (_p, fix) => { fixes.push(fix); return { draft: { ...good, message: `${good.message} Take 10% off.` }, model: 'm', usage: null }; };
    const r = await draftAll(m.store, none, bad, now);
    expect(fixes).toHaveLength(2); expect(fixes[1]).toContain('percent'); expect(r.drafted).toBe(0); expect(m.added).toEqual([]);
  });
  it('keeps a fresh draft, rewrites an old one, settles a send that never finished', async () => {
    const t = (o: Partial<Touch>) => [{ id: 't1', ...touch({ status: 'ready', acted_at: null, ...o }) }];
    const fresh = morning([prop()], t({ drafted_at: '2026-12-23T12:00:00Z' })); await draftAll(fresh.store, none, ai, now);
    expect([fresh.added.length, fresh.closed]).toEqual([0, []]);
    const p = prop({ sent_at: '2026-12-10T00:00:00Z', sign_emailed_at: null });
    const old = morning([p], t({ drafted_at: '2026-12-14T12:00:00Z' })); await draftAll(old.store, none, ai, now);
    expect([old.added.length, old.closed]).toEqual([1, ['t1:expired']]);
    const stuck = morning([prop()], t({ status: 'sending', acted_at: '2026-12-24T01:00:00Z' })); await draftAll(stuck.store, none, ai, now);
    expect([stuck.added.length, stuck.settled]).toEqual([0, ['t1']]);
  });
});

function desk(o: { p?: Partial<Prop>; status?: string; s?: Settings; result?: 'sent' | 'refused' | 'unsure'; replies?: { at: string; subject: string }[]; claim?: boolean; link?: boolean } = {}) {
  const mails: Mail[] = [], log: string[] = [];
  const p = prop(o.p), f: FollowUp = { id: 'f1', proposal_id: 'p1', status: o.status ?? 'ready', kind: 'age', subject: 's', body: 'b', drafted_at: '' };
  const store: SendStore = { settings: async () => o.s ?? S, get: async id => id === 'f1' ? { f, p } : null, claim: async () => o.claim ?? true, release: async () => { log.push('release'); },
    finish: async (_i, st) => { log.push(st); }, setLink: async () => o.link ?? true, restoreLink: async () => { log.push('restore'); }, afterSend: async () => { log.push('after'); },
    skip: async () => true, markReplied: async () => { log.push('replied'); } };
  const send = (me = { id: 'rep1', role: 'rep' }, body = 'Hi Pat,\n\nJust checking in on the beam.', to = 'pat@example.com') =>
    sendOne({ store, replies: async () => o.replies ?? [], mail: async m => { mails.push(m); return o.result ?? 'sent'; }, newLink: async () => ({ url: 'https://x/?sign=t', hash: 'h' }), office: 'office@example.org', now }, me, { id: 'f1', subject: 'Your beam', body, to });
  return { mails, log, send, store };
}

describe('sending', () => {
  it('sends what the rep approved, once, with replies to the rep and the office', async () => {
    const d = desk(), r = await d.send();
    expect(r.status).toBe(200);
    expect(d.mails).toHaveLength(1);
    expect(d.mails[0]).toMatchObject({ to: 'pat@example.com', replyTo: ['tina@example.org', 'office@example.org'], subject: 'Your beam' });
    expect(d.log).toEqual(['sent', 'after']);
  });
  it('sends nothing when anything has changed', async () => {
    const cases = { off: desk({ s: { ...S, on: false } }), signed: desk({ p: { status: 'signed' } }), stopped: desk({ p: { followups_off: true } }), handled: desk({ status: 'sent' }),
      twoTaps: desk({ claim: false }), signedJustNow: desk({ link: false }), replied: desk({ replies: [{ at: '2026-12-24T09:00:00Z', subject: 'Re: hi' }] }) };
    for (const [k, d] of Object.entries(cases)) { expect((await d.send()).status, k).toBeGreaterThanOrEqual(400); expect(d.mails, k).toEqual([]); }
    expect(cases.replied.log).toEqual(['replied']);
  });
  it('another rep cannot send or skip it; the office can', async () => {
    const d = desk();
    expect((await d.send({ id: 'rep2', role: 'rep' })).status).toBe(404);
    expect((await skipOne(d.store, { id: 'rep2', role: 'rep' }, 'f1')).status).toBe(404);
    expect(d.mails).toEqual([]);
    expect((await d.send({ id: 'x', role: 'office' })).status).toBe(200);
  });
  it('will not send a typed-in discount or to two addresses', async () => {
    const d = desk();
    expect((await d.send(undefined, 'Hi Pat, I can do 10% off today.')).status).toBe(400);
    expect((await d.send(undefined, undefined, 'a@example.com,b@example.com')).status).toBe(400);
    expect(d.mails).toEqual([]);
  });
  it('refused: the old link works again and the draft waits. Unsure: never tried twice', async () => {
    const no = desk({ result: 'refused' });
    expect((await no.send()).status).toBe(502); expect(no.log).toEqual(['restore', 'release']);
    const maybe = desk({ result: 'unsure' });
    expect((await maybe.send()).body.unsure).toBe(true); expect(maybe.log).toEqual(['unsure', 'after']);
  });
});
