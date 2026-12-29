import { describe, expect, it } from 'vitest';
import { addDays, behind, bySource, place, standing, triesOf, type NewLead, type Touch } from './newLeads';
import { fromCall, fromMail, fromMessage, fromNote, pacificToIso } from '../../../supabase/functions/new-leads-sync/logic';

const NOW = Date.parse('2026-12-22T15:00:00Z'); // Tue 10 AM ET
let n = 0;
const touch = (at: string, x: Partial<Touch> = {}): Touch => ({ id: `t${n++}`, at, kind: 'call', direction: 'out', who: 'Jenna Myers', auto: false, seconds: 20, flag: null, detail: null, source: 'podium', ...x });
const lead = (x: Partial<NewLead> = {}): NewLead => ({ customer_id: '1', added_at: '2026-12-21T15:00:00Z', channel: 'Facebook ads (SLM)', name: 'A', city: null, address: null, phone: '7575550100',
  email: null, added_by: null, booked: false, booked_at: null, visit_day: null, touches: [], state: 'open', state_at: null, owner: null, next_at: null, note: null, ...x });
const at = (l: Partial<NewLead>, now = NOW) => standing(lead(l), now);

describe('where a lead stands', () => {
  it('automatic emails and AI texts are not follow-up', () => {
    const s = at({ touches: [touch('2026-12-21T15:01:00Z', { kind: 'email', who: 'Automatic', auto: true }), touch('2026-12-21T15:02:00Z', { kind: 'text', who: 'Talent AI', auto: true })] });
    expect(s).toMatchObject({ bucket: 'new', firstAt: null, tries: 0, why: 'Only the AI has texted' });
  });
  it('a Podium call moves it to the next try, one day on, then due', () => {
    const touches = [touch('2026-12-22T14:00:00Z')];
    expect(at({ touches })).toMatchObject({ bucket: 'later', nextOn: '2026-12-23', owner: 'Jenna Myers', tries: 1 });
    expect(at({ touches }, NOW + 864e5).bucket).toBe('due');
  });
  it('a tap and the same Podium call are one try; a second call the next day is another', () => {
    expect(triesOf([touch('2026-12-21T15:00:00Z'), touch('2026-12-21T15:05:00Z', { source: 'app', flag: 'no_answer' }), touch('2026-12-22T15:00:00Z')])).toHaveLength(2);
  });
  it('a text back waits on us until someone answers; the AI answering a text counts, but not for a missed call', () => {
    const text = touch('2026-12-22T10:00:00Z', { kind: 'text', direction: 'in', who: null });
    const ai = touch('2026-12-22T10:01:00Z', { kind: 'text', who: 'Talent AI', auto: true });
    expect(at({ touches: [text] })).toMatchObject({ bucket: 'replied', since: text.at, why: 'Texted back' });
    expect(at({ touches: [text, ai] }).bucket).toBe('new');
    const missed = touch('2026-12-22T10:00:00Z', { direction: 'in', who: null, flag: 'missed' });
    expect(at({ touches: [missed, ai] }).bucket).toBe('replied');
    expect(at({ touches: [missed, touch('2026-12-22T11:00:00Z')] }).bucket).toBe('later');
  });
  it('picking up their call is contact, and talking waits 3 days', () => {
    expect(at({ touches: [touch('2026-12-22T14:00:00Z', { direction: 'in', seconds: 200 })] })).toMatchObject({ bucket: 'later', nextOn: '2026-12-25', why: 'Talked, not booked' });
  });
  it('a date someone set wins until they are contacted again', () => {
    const touches = [touch('2026-12-21T16:00:00Z')];
    expect(at({ touches, next_at: '2026-12-30T14:00:00Z' })).toMatchObject({ bucket: 'later', nextOn: '2026-12-30' });
    expect(at({ touches: [...touches, touch('2026-12-22T14:00:00Z')], next_at: '2026-12-21T17:00:00Z' }).nextOn).toBe('2026-12-24');
  });
  it('comes off the list after 5 tries, a visit, or a bad-lead note, and can be put back', () => {
    const five = [14, 15, 16, 17, 18].map(d => touch(`2026-12-${d}T15:00:00Z`));
    expect(at({ touches: five })).toMatchObject({ bucket: 'done', why: 'Tried 5 times, no booking' });
    expect(at({ touches: five, state_at: '2026-12-22T14:00:00Z' }).bucket).toBe('due');
    expect(at({ booked: true }).why).toBe('Booked');
    const bad = [touch('2026-12-22T12:00:00Z', { kind: 'note', flag: 'bad', detail: 'bad lead' })];
    expect(at({ touches: bad }).bucket).toBe('done');
    expect(at({ touches: bad, state_at: '2026-12-22T14:00:00Z' }).bucket).toBe('due');
  });
  it('a Booked tap with no FieldRoutes visit after a day comes back', () => {
    expect(at({ state: 'booked', state_at: '2026-12-22T14:00:00Z' }).bucket).toBe('done');
    expect(at({ state: 'booked', state_at: '2026-12-21T14:00:00Z' })).toMatchObject({ bucket: 'due', why: 'Marked booked, but FieldRoutes has no visit yet' });
  });
  it('longest wait first; no next call on a Sunday', () => {
    const p = place([lead({ customer_id: 'b' }), lead({ customer_id: 'a', added_at: '2026-12-10T15:00:00Z' })], NOW);
    expect(p.new.map(x => x.lead.customer_id)).toEqual(['a', 'b']);
    expect(addDays('2026-12-26', 1)).toBe('2026-12-28');
  });
});

describe('numbers', () => {
  it('times only leads that came in on their own, and counts booked ones with no contact found separately', () => {
    const { total } = bySource([
      lead({ touches: [touch('2026-12-21T15:30:00Z')] }), lead({ touches: [touch('2026-12-21T17:00:00Z')], booked: true, booked_at: '2026-12-21T17:05:00Z' }),
      lead({ added_by: 'Jenna Myers', touches: [touch('2026-12-21T14:50:00Z')] }), lead({ booked: true, booked_at: '2026-12-21T15:15:00Z' }), lead(),
    ]);
    expect(total).toMatchObject({ leads: 5, reached: 4, medianMin: 30, booked: 2, bookedPct: 40, untouched: 1 });
  });
  it('gives no speed for a source with only a couple of leads', () => {
    expect(bySource([lead({ touches: [touch('2026-12-21T15:30:00Z')] })]).total.medianMin).toBeNull();
  });
  it('says which source is behind', () => {
    const ok = { ok_at: '2026-12-22T14:50:00Z', error: null };
    expect(behind({ podium_calls: ok, podium_texts: { ok_at: '2026-12-22T09:00:00Z', error: 'x' }, office_email: ok }, NOW)).toEqual(['Podium texts', 'FieldRoutes notes']);
  });
});

describe('reading each source', () => {
  const users = [{ uid: 'j', name: 'Jenna  Myers' }, { uid: 'b', name: 'Jake Barnett' }];
  const msg = (x: object) => fromMessage('1', { uid: 'm', createdAt: '2026-12-13T13:36:49Z', items: [{ sourceType: 'outbound', deliveryStatus: 'sent' }], ...x }, users, 'phone');
  it('Podium texts: person, AI, automatic, failed, STOP', () => {
    expect(msg({ senderUid: 'j' })).toMatchObject({ who: 'Jenna Myers', auto: false, direction: 'out' });
    expect(msg({ senderUid: 'b' })).toMatchObject({ who: 'Talent AI', auto: true });
    expect(msg({})).toMatchObject({ who: 'Automatic', auto: true });
    expect(msg({ senderUid: 'j', failureReason: 'landline' })).toBeNull();
    const inbound = [{ sourceType: 'inbound', deliveryStatus: 'received' }];
    expect(msg({ items: inbound, body: 'Stop.' })).toMatchObject({ direction: 'in', flag: 'stop', auto: false });
    expect(msg({ items: inbound, body: 'please stop by Friday' })).toMatchObject({ flag: null, detail: null });
    for (const body of ['Ok thank you!', '👍', 'Sounds good, thanks', 'Liked “See you Friday”', 'Thanks 🙏🏽']) expect(msg({ items: inbound, body })?.detail, body).toBe('thanks');
    for (const body of ['Ok when can you come?', 'Yes', 'thanks but not interested', '?', '', '757', 'Ok 3pm']) expect(msg({ items: inbound, body })?.detail, body).toBeNull();
  });
  it('Podium calls: missed, answered, AI', () => {
    const c = (x: object) => fromCall('1', { uid: 'c', startedAt: '2026-12-13T13:36:49Z', direction: 'inbound', ...x }, users);
    expect(c({ hasVoicemail: true })?.flag).toBe('voicemail');
    expect(c({ userUid: 'j', durationSeconds: 60 })).toMatchObject({ who: 'Jenna Myers', flag: null, seconds: 60 });
    expect(c({ handledByAi: true })).toMatchObject({ auto: true, flag: null });
  });
  it('FieldRoutes notes: Pacific time, contact words, bad leads, no reminders', () => {
    const note = (type: string, notes: string, x: object = {}) => fromNote({ noteID: '9', customerID: '1', dateAdded: '2026-12-14 11:22:12', type, notes, employeeID: '10671', employeeName: 'Brittany McCarter', emailStatus: '', ...x });
    expect(note('Notes', 'Called and left vm to schedule inspection')).toMatchObject({ at: '2026-12-14T19:22:12.000Z', who: 'Brittany McCarter', kind: 'note', flag: null });
    expect(note('Notes', 'Does not have a closing date currently')).toBeNull();
    expect(note('Notes', 'Emailed Support via Outlook')).toBeNull();
    expect(note('Notes', 'Called and she said she reached out to another company.')?.flag).toBe('bad');
    expect(note('SMS Appointment Reminder', 'Reminder')).toBeNull();
    expect(note('Sent Email', 'Welcome', { employeeID: '0', employeeName: null, emailStatus: 'delivered' })).toMatchObject({ auto: true, who: 'Automatic' });
    expect(note('Sent Email', 'Welcome', { employeeID: '0', emailStatus: 'failed' })).toBeNull();
    expect(pacificToIso('2026-07-01 09:00:00')).toBe('2026-07-01T16:00:00.000Z');
  });
  it('office@ email never carries the subject or words', () => {
    expect(fromMail('1', { id: 'x', at: '2026-12-14T10:00:00Z', inbound: false, who: 'Office' })).toMatchObject({ who: 'Office', detail: null, auto: false });
  });
});
