// New Leads (Nathan 2026-12-26): homeowner leads with no visit booked, and what is known about who followed up. Follow-ups are read
// from Podium, the office@ mailbox and FieldRoutes by the new-leads-sync edge function; the buttons are only for what those can't see
// (a call from someone's own cell phone). Welcome emails, reminders and Barnett's Talent AI texts never count as a follow-up.
import { supabase } from './supabase';

export type Touch = {
  id: string; at: string; kind: 'call' | 'text' | 'email' | 'note'; direction: 'out' | 'in'; who: string | null; auto: boolean;
  seconds: number | null; flag: 'missed' | 'voicemail' | 'stop' | 'bad' | 'talked' | 'no_answer' | null; detail: string | null;
  source: 'podium' | 'office_email' | 'fieldroutes' | 'app';
};
export type NewLead = {
  customer_id: string; added_at: string; channel: string; name: string | null; city: string | null; address: string | null;
  phone: string | null; email: string | null; added_by: string | null;
  booked: boolean; booked_at: string | null; visit_day: string | null; touches: Touch[];
  state: 'open' | 'booked' | 'not_fit'; state_at: string | null; owner: string | null; next_at: string | null; note: string | null;
};
export type SyncInfo = Record<string, { ok_at: string | null; error: string | null }>;
export type NewLeadsData = { leads: NewLead[]; owners: string[]; sync: SyncInfo };
export type LeadAction = 'talked' | 'no_answer' | 'texted' | 'booked' | 'not_fit' | 'open' | 'owner' | 'note' | 'next';

/** replied = they wrote or called and nobody answered; new = no person has tried yet; due = time to try again; later = next try is set. */
export type Bucket = 'replied' | 'new' | 'due' | 'later' | 'done';
export type Standing = {
  bucket: Bucket; since: string; firstAt: string | null; tries: number; last: Touch | null; ai: boolean; stopTexts: boolean;
  nextOn: string | null; owner: string | null; why: string;
};

/** Days to wait after the 1st, 2nd, 3rd and 4th try with no booking. After the 5th the lead comes off the list. */
export const CADENCE = [1, 2, 4, 7];
const HOUR = 3_600_000;
const ms = (iso: string) => Date.parse(iso);
export const dayET = (iso: string | number) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

/** That many days on, moved off a Sunday. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** A person at Talent reached out, or picked up when they called. */
export const byPerson = (t: Touch) => !t.auto && (t.direction === 'out' || (t.kind === 'call' && !!t.who && !t.flag));
const spoke = (t: Touch) => t.flag === 'talked' || (t.kind === 'call' && byPerson(t) && (t.seconds ?? 0) >= 90);

/** Tries by a person. A tap in the app within an hour of the same call in Podium is one try, and so are several texts in one day. */
export function triesOf(touches: Touch[]): Touch[] {
  const out: Touch[] = [];
  for (const t of touches.filter(byPerson)) {
    const same = out.some(o => (o.kind === t.kind || o.source === 'app' || t.source === 'app') && (
      t.kind === 'call' ? Math.abs(ms(t.at) - ms(o.at)) < HOUR : dayET(o.at) === dayET(t.at)));
    if (!same) out.push(t);
  }
  return out;
}

export function standing(l: NewLead, now: number): Standing {
  const ts = [...l.touches].sort((a, b) => ms(a.at) - ms(b.at));
  const people = ts.filter(byPerson), tries = triesOf(ts), last = people[people.length - 1] ?? null, first = people[0] ?? null;
  const ai = ts.some(t => t.who === 'Talent AI'), stopTexts = ts.some(t => t.flag === 'stop');
  const named = [...people].reverse().find(t => t.who && t.who !== 'Office')?.who ?? null;
  const base = { firstAt: first?.at ?? null, tries: tries.length, last, ai, stopTexts, owner: l.owner ?? named, nextOn: null, since: l.added_at };
  const done = (why: string): Standing => ({ ...base, bucket: 'done', why });

  if (l.booked) return done('Booked');
  if (l.state === 'not_fit') return done(l.note ? `Not a fit: ${l.note}` : 'Not a fit');
  const reopened = l.state === 'open' && l.state_at ? ms(l.state_at) : 0;
  const bad = [...ts].reverse().find(t => t.flag === 'bad');
  if (bad && ms(bad.at) > reopened) return done(`Not a fit (FieldRoutes note): ${bad.detail ?? ''}`.trim());
  if (l.state === 'booked') {
    // A tap is not a booking until FieldRoutes has the visit.
    if (l.state_at && now - ms(l.state_at) > 24 * HOUR) return { ...base, bucket: 'due', since: l.state_at, why: 'Marked booked, but FieldRoutes has no visit yet' };
    return done('Marked booked, waiting for the visit to show in FieldRoutes');
  }

  // They got in touch and nobody answered. The AI answering a text counts as answered; a missed call needs a person.
  const answered = (t: Touch) => ts.some(o => ms(o.at) > ms(t.at) && (byPerson(o) || (t.kind === 'text' && o.who === 'Talent AI')));
  const open = ts.find(t => t.direction === 'in' && !byPerson(t) && !t.auto && t.flag !== 'stop' && !(t.kind === 'text' && t.detail === 'thanks') && !answered(t));
  if (open) return { ...base, bucket: 'replied', since: open.at, why: open.kind === 'call' ? (open.flag === 'voicemail' ? 'Left us a voicemail' : 'Called us, nobody picked up') : open.kind === 'text' ? 'Texted back' : 'Emailed back' };
  const today = dayET(now);
  if (!last) {
    if (l.next_at && dayET(l.next_at) > today) return { ...base, bucket: 'later', nextOn: dayET(l.next_at), why: 'Next call set' };
    return { ...base, bucket: 'new', why: ai ? 'Only the AI has texted' : l.added_by ? `Typed in by ${l.added_by}, no call or message found` : 'No call or message from a person found' };
  }
  const setNext = l.next_at && ms(l.next_at) > ms(last.at) ? dayET(l.next_at) : null;
  if (!setNext && tries.length > CADENCE.length && ms(last.at) > reopened) return done(`Tried ${tries.length} times, no booking`);
  const talked = people.some(t => spoke(t) && dayET(t.at) === dayET(last.at)); // a quick call back the same day does not undo a talk
  const nextOn = setNext ?? (ms(last.at) <= reopened ? today : null) ?? addDays(dayET(last.at), talked ? 3 : CADENCE[Math.min(tries.length, CADENCE.length) - 1]);
  return { ...base, bucket: nextOn <= today ? 'due' : 'later', since: last.at, nextOn, why: talked ? 'Talked, not booked' : `Tried ${tries.length === 1 ? 'once' : `${tries.length} times`}` };
}

export type Placed = { lead: NewLead; s: Standing };
/** Every lead with where it stands, in the order to work them: longest wait first in each group. */
export function place(leads: NewLead[], now: number): Record<Bucket, Placed[]> {
  const out: Record<Bucket, Placed[]> = { replied: [], new: [], due: [], later: [], done: [] };
  for (const lead of leads) { const s = standing(lead, now); out[s.bucket].push({ lead, s }); }
  const old = (a: Placed, b: Placed) => ms(a.s.since) - ms(b.s.since);
  out.replied.sort(old); out.new.sort(old);
  out.due.sort((a, b) => (a.s.nextOn ?? '').localeCompare(b.s.nextOn ?? '') || old(a, b));
  out.later.sort((a, b) => (a.s.nextOn ?? '').localeCompare(b.s.nextOn ?? '') || old(a, b));
  out.done.sort((a, b) => ms(b.lead.added_at) - ms(a.lead.added_at));
  return out;
}

export type SourceStat = { channel: string; leads: number; reached: number; medianMin: number | null; booked: number; bookedPct: number; untouched: number };
/** Speed and booking by source. The speed is only for leads that came in on their own: when the office types one in, they are
 *  usually on the phone already. A visit in FieldRoutes counts as contact, from when it was booked (no booking time in FieldRoutes = not timed). "Untouched" = neither found. */
export function bySource(leads: NewLead[]): { rows: SourceStat[]; total: SourceStat } {
  const stat = (channel: string, ls: NewLead[]): SourceStat => {
    const waits: number[] = [];
    let reached = 0, untouched = 0;
    for (const l of ls) {
      const at = [...l.touches.filter(byPerson).map(t => t.at), ...(l.booked && l.booked_at ? [l.booked_at] : [])].map(ms).sort((a, b) => a - b)[0];
      if (at != null || l.booked) reached++; else untouched++;
      if (at != null && !l.added_by && !(l.booked && !l.booked_at)) waits.push(Math.max(0, (at - ms(l.added_at)) / 60_000));
    }
    waits.sort((a, b) => a - b);
    const k = Math.floor(waits.length / 2), booked = ls.filter(l => l.booked).length;
    return { channel, leads: ls.length, reached, untouched, booked, bookedPct: ls.length ? Math.round((booked / ls.length) * 100) : 0,
      medianMin: waits.length >= 3 ? Math.round(waits.length % 2 ? waits[k] : (waits[k - 1] + waits[k]) / 2) : null };
  };
  const rows = [...new Set(leads.map(l => l.channel))].map(c => stat(c, leads.filter(l => l.channel === c)));
  rows.sort((a, b) => b.leads - a.leads || a.channel.localeCompare(b.channel));
  return { rows, total: stat('All sources', leads) };
}

/** "25 min", "3 hours", "6 days". */
export function span(minutes: number): string {
  if (minutes < 1) return 'under a minute';
  if (minutes < 90) return `${Math.round(minutes)} min`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} hours`;
  return `${Math.round(minutes / 1440)} days`;
}

const NAMES: Record<string, string> = { podium_calls: 'Podium calls', podium_texts: 'Podium texts', office_email: 'the office@ mailbox', fieldroutes: 'FieldRoutes notes' };
/** Sources not read in the last 2 hours of the working day, so an old list never looks current. */
export function behind(sync: SyncInfo, now: number): string[] {
  const hour = Number(new Date(now).toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }));
  const limit = (hour < 9 ? 14 : 2) * HOUR; // it does not run overnight
  return Object.keys(NAMES).filter(k => !sync[k]?.ok_at || now - ms(sync[k].ok_at!) > limit).map(k => NAMES[k]);
}

export function touchText(t: Touch): string {
  const who = t.who ?? 'Someone';
  if (t.flag === 'stop') return 'They texted STOP';
  if (t.direction === 'in' && !byPerson(t)) return t.kind === 'call' ? (t.auto ? 'They called, the AI answered' : t.flag === 'voicemail' ? 'They called and left a voicemail' : 'They called, nobody picked up') : t.kind === 'text' ? (t.detail === 'thanks' ? 'They texted thanks or OK' : 'They texted') : 'They emailed';
  if (t.kind === 'note') return `${who} noted: ${t.detail ?? ''}`;
  if (t.kind === 'call') {
    const long = t.seconds ? `, ${t.seconds < 60 ? `${t.seconds} sec` : `${Math.round(t.seconds / 60)} min`}` : '';
    if (t.flag === 'no_answer') return `${who} called, no answer`;
    if (t.flag === 'talked') return `${who} talked to them`;
    return t.direction === 'in' ? `They called, ${who} picked up${long}` : `${who} called${long}`;
  }
  return t.auto ? `${who === 'Automatic' ? 'Automatic' : who} ${t.kind}` : `${who} ${t.kind === 'text' ? 'texted' : 'emailed'}`;
}

export async function loadNewLeads(): Promise<NewLeadsData> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.rpc('new_leads');
  if (error) throw new Error(error.message);
  return data as NewLeadsData;
}
export async function leadAct(customer: string, action: LeadAction, value?: string | null) {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { error } = await supabase.rpc('new_lead_act', { p_customer: customer, p_action: action, p_value: value ?? null });
  if (error) throw new Error(error.message);
}
