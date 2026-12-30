// "Customer out of town, call again in January" (Nathan 2026-12-29): a note that says when to call back keeps a customer off the call
// list until that day. Pure rules, no network, so the app's tests cover them. A note that asks for a later call without a date gives null.
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, couple: 2, three: 3, few: 3, four: 4, five: 5, six: 6 };
/** Asks for a later call. "Called" and "calling" are past or present, so they don't count. */
const ASKS = /\b(call|contact|reach out|check( back)?( in)?|follow[- ]?up|try|get back|touch base|revisit|circle back)\b(?! (log|center|tag))[^.;!?]{0,60}?\b(back|again|in|after|on|until|next|later|around|mid|early|late)\b|\b(out of town|traveling|on vacation|away|hold off|wait(ing)?|not ready|back in town)\b[^.;!?]{0,40}?\b(until|till|til|in|after|next)\b/i;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const M = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

export function callbackDate(text: string, notedAt: string): { asks: boolean; on: string | null } {
  const m0 = text.match(ASKS);
  if (!m0) return { asks: false, on: null };
  const day = new Date(notedAt).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const [y, mo, dd] = day.split('-').map(Number), at = (Y: number, m: number, d: number) => new Date(Date.UTC(Y, m, d, 12));
  const from = at(y, mo - 1, dd), s = text.slice(m0.index);
  // Only a day after the note, and within a year.
  const ok = (d: Date) => (d > from && d.getTime() - from.getTime() <= 366 * 864e5 ? { asks: true, on: iso(d) } : { asks: true, on: null });
  const next = (m: number, d: number) => { const t = at(y, m, d); return t > from ? t : at(y + 1, m, d); };
  let m = s.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2}|\d{4}))?\b/);
  if (m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31) return ok(m[3] ? at(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1] - 1, +m[2]) : next(+m[1] - 1, +m[2]));
  m = s.match(/\b(?:in|after|about)?\s*(?:about |another |a )?(\d{1,2}|an?|one|two|couple|three|few|four|five|six)(?: of)?(?:\s*(?:-|to|or)\s*\d{1,2})? (day|week|month)s?\b/i);
  if (m) { const n = NUM[m[1].toLowerCase()] ?? +m[1]; return ok(m[2].toLowerCase() === 'month' ? at(y, mo - 1 + n, dd) : at(y, mo - 1, dd + n * (m[2].toLowerCase() === 'week' ? 7 : 1))); }
  if (/\bnext week\b/i.test(s)) return ok(at(y, mo - 1, dd + 7 - ((from.getUTCDay() + 6) % 7))); // that Monday
  if (/\bnext month\b/i.test(s)) return ok(at(y, mo, 1));
  if (/\b(after|until|til+) (the )?(holidays?|new year'?s?|first of the year)\b|\b(first of the|in the|next|new) year\b/i.test(s)) return ok(at(y + 1, 0, 4));
  if (/\bafter thanksgiving\b/i.test(s)) return ok(next(10, 30));
  m = s.match(new RegExp(`\\b(early |mid[- ]?|late |end of |after )?${M}\\.?(?: (\\d{1,2})(?:st|nd|rd|th)?\\b(?!:))?`, 'i'));
  // "may" is a month only when it is written like one ("in May", "May 5").
  if (m && !(m[2].toLowerCase() === 'may' && !m[3] && !/\b(in|until|til+|after|early|mid|late|of)[ -]may\b/i.test(s))) {
    const k = MONTHS.findIndex(x => x.startsWith(m![2].toLowerCase().slice(0, 3))), part = (m[1] ?? '').trim().toLowerCase();
    if (part === 'after' && !m[3]) return ok(next((k + 1) % 12, 1));
    return ok(next(k, m[3] ? Math.min(31, +m[3]) : part.startsWith('mid') ? 15 : part === 'late' || part === 'end of' ? 22 : 2));
  }
  m = s.match(/\b(?:in|until|til+|after)(?: the)? (spring|summer|fall|winter)\b/i);
  if (m) return ok(next({ spring: 2, summer: 5, fall: 8, winter: 11 }[m[1].toLowerCase()]!, 20));
  return { asks: true, on: null };
}

export type CallbackRow = { note_id: string; customer_id: string; at: string; who: string; detail: string; call_on: string | null };
// deno-lint-ignore no-explicit-any
export function callbackNote(n: Record<string, any>, at: string | null): CallbackRow | null {
  if (!at || !n.noteID || !n.customerID || String(n.employeeID ?? '0') === '0' || !['Notes', 'Phone Call', 'Red Note'].includes(String(n.type ?? ''))) return null;
  const text = String(n.notes ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  const c = callbackDate(text, at);
  if (!c.asks) return null;
  return { note_id: String(n.noteID), customer_id: String(n.customerID), at, who: String(n.employeeName ?? '').replace(/\s+/g, ' ').trim() || 'Office', detail: text.slice(0, 160), call_on: c.on };
}
