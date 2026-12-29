// What counts as following up on a lead (Nathan 2026-12-26: "tied into Podium, email (office address) etc... so you know when
// things get followed up on"). Pure rules, no network, so the app's tests cover them. Message and email text is never kept.

/** One contact with a lead. auto = nobody at Talent did it by hand (welcome emails, reminders, Barnett's Talent AI). */
export type TouchRow = {
  id: string; customer_id: string; at: string; kind: 'call' | 'text' | 'email' | 'note'; direction: 'out' | 'in';
  who: string | null; auto: boolean; seconds: number | null; flag: 'missed' | 'voicemail' | 'stop' | 'bad' | null;
  detail: string | null; source: 'podium' | 'office_email' | 'fieldroutes' | 'app';
};

export const digits = (s: unknown) => { const d = String(s ?? '').replace(/\D/g, '').slice(-10); return d.length === 10 ? d : null; };
export const emailKey = (s: unknown) => { const e = String(s ?? '').trim().toLowerCase(); return e.includes('@') ? e : null; };

/** FieldRoutes writes Pacific time with no zone on it. */
export function pacificToIso(v: unknown): string | null {
  const m = String(v ?? '').match(/^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)/);
  if (!m || m[1].startsWith('0000')) return null;
  const asUtc = Date.parse(`${m[1]}T${m[2]}Z`);
  const zone = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', timeZoneName: 'longOffset' });
  const off = (t: number) => Number((zone.formatToParts(t).find(p => p.type === 'timeZoneName')?.value ?? 'GMT-08:00').slice(3, 6));
  return new Date(asUtc - off(asUtc - off(asUtc) * 3_600_000) * 3_600_000).toISOString();
}

/** Podium logins that text on their own. Barnett Enterprise Group's "Talent AI" sends under Jake Barnett's login. */
const AI_USERS = /^(jake barnett|reid roberts|ai agent)$/i;
export type PodiumUser = { uid: string; name: string };
const sender = (users: PodiumUser[], uid: unknown) => {
  const name = users.find(u => u.uid === uid)?.name.replace(/\s+/g, ' ').trim() ?? null;
  return name && AI_USERS.test(name) ? { who: 'Talent AI', auto: true } : { who: name, auto: false };
};

const STOP = /^\s*(stop|stopall|unsubscribe|end|quit|cancel|opt ?out|revoke)[\s.!]*$/i;
/** "Ok thanks", a thumbs up, or an iPhone reaction needs no answer. Only that it was one is kept, never the words. */
export const isThanks = (body: unknown) => {
  const s = String(body ?? '').trim();
  return /^(liked|loved|emphasized|laughed at|👍|❤️?) ?(“|"|an image|to “)/i.test(s) ||
    (/[a-z\p{Extended_Pictographic}]/iu.test(s) && s.replace(/\b(ok(ay)?|k|thanks?|thank you|thx|ty|so much|very much|again|great|perfect|awesome|sounds good|got it|will do|you too|have a (good|great|nice) (day|night|one|evening|weekend)|you|and)\b/gi, '').replace(/[\s.,!\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f]/gu, '') === '');
};

// deno-lint-ignore no-explicit-any
type Raw = Record<string, any>;

export function fromMessage(customer_id: string, m: Raw, users: PodiumUser[], channel: string): TouchRow | null {
  if (!m.uid || !m.createdAt) return null;
  const inbound = (m.items ?? []).some((i: Raw) => i.sourceType === 'inbound');
  // A text that never reached the customer is not a follow-up.
  if (!inbound && (m.failureReason || (m.items?.length && m.items.every((i: Raw) => /fail|undeliver/i.test(i.deliveryStatus ?? ''))))) return null;
  const s = sender(users, m.senderUid);
  return { id: `pm:${m.uid}`, customer_id, at: new Date(m.createdAt).toISOString(), kind: channel === 'email' ? 'email' : 'text', direction: inbound ? 'in' : 'out',
    who: inbound ? null : m.senderUid ? s.who : 'Automatic', auto: !inbound && (!m.senderUid || s.auto), seconds: null,
    flag: inbound && STOP.test(m.body ?? '') ? 'stop' : null, detail: inbound && isThanks(m.body) ? 'thanks' : null, source: 'podium' };
}

export function fromCall(customer_id: string, c: Raw, users: PodiumUser[]): TouchRow | null {
  const at = c.startedAt ?? c.createdAt;
  if (!c.uid || !at) return null;
  const inbound = c.direction === 'inbound', s = sender(users, c.userUid), ai = !!c.handledByAi;
  const missed = inbound && !c.userUid && !ai;
  return { id: `pc:${c.uid}`, customer_id, at: new Date(at).toISOString(), kind: 'call', direction: inbound ? 'in' : 'out',
    who: ai ? 'Talent AI' : s.who, auto: ai || s.auto, seconds: c.durationSeconds ?? null,
    flag: missed ? (c.hasVoicemail ? 'voicemail' : 'missed') : null, detail: null, source: 'podium' };
}

export function fromMail(customer_id: string, m: { id: string; at: string; inbound: boolean; who: string }): TouchRow {
  return { id: `em:${m.id}:${customer_id}`, customer_id, at: new Date(m.at).toISOString(), kind: 'email', direction: m.inbound ? 'in' : 'out',
    who: m.inbound ? null : m.who, auto: false, seconds: null, flag: null, detail: null, source: 'office_email' };
}

/** Words the office uses in a FieldRoutes note when they reached out. */
const CONTACTED = /\b(called|calling|spoke|talked|texted|emailed(?! support)|l\/?vm|left (a |an? )?(vm|voice ?mail|message|msg)|no answer|voice ?mail)\b/i;
/** ...and when the lead is no good. Read as Not a fit; the note is shown and the lead can be put back. */
const BAD = /\b(bad lead|wrong number|not interested|out of (our |the )?(service )?area|spam|scam|do not (call|contact)|(meant|trying) to (contact|call|reach) (another|a different)|(reached out to|(going|went) with|hired|chose|using) (another|a different|someone else))\b/i;

/** Staff notes and texts typed in FieldRoutes, plus its automatic emails. Reminders, receipts and contracts are not follow-up. */
export function fromNote(n: Raw): TouchRow | null {
  const at = pacificToIso(n.dateAdded) ?? pacificToIso(n.date);
  if (!n.noteID || !n.customerID || !at) return null;
  const type = String(n.type ?? ''), person = String(n.employeeID ?? '0') !== '0';
  const base = { id: `fr:${n.noteID}`, customer_id: String(n.customerID), at, seconds: null, flag: null, detail: null, source: 'fieldroutes' as const,
    who: person ? String(n.employeeName ?? '').replace(/\s+/g, ' ').trim() || 'Office' : 'Automatic', auto: !person };
  if (/^(failed|dropped|undelivered|bounced)$/i.test(n.emailStatus ?? '')) return null;
  if (/^sms (received|reply|replied|response)/i.test(type)) return { ...base, kind: 'text', direction: 'in', who: null, auto: false };
  if (type === 'SMS Sent') return { ...base, kind: 'text', direction: 'out' };
  if (type === 'Sent Email') return { ...base, kind: 'email', direction: 'out' };
  if (!person || !['Notes', 'Phone Call', 'Red Note', 'Technician Notes'].includes(type)) return null;
  const text = String(n.notes ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  const bad = BAD.test(text);
  if (!text || (!bad && type !== 'Phone Call' && !CONTACTED.test(text))) return null;
  return { ...base, kind: 'note', direction: 'out', flag: bad ? 'bad' : null, detail: text.slice(0, 160) };
}
