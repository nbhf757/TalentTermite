// Photos draft the inspection (Nathan 2026-12-24). The edge function photo-inspection reads this home's CompanyCam photos
// from the latest visit and drafts the answers photos can settle. Nothing is filled in until the rep taps it. Before the
// proposal goes out, anything the photos show that the form doesn't is listed for the rep to fix or confirm.
// Termites are never answered from photos (they showed only 3 of 10 in the test); possible signs are something to check.
import { isNegative, maxMoisture, WOOD_MOISTURE_PCT, type Answers } from './inspection';
import { supabase } from './supabase';

// John Tessier and Tyler Jackson only while they test it (Nathan 2026-12-25). The server has the same list in read.ts. To open
// it to everyone, drop both lists, and add the Help topic and What's new entry back (commit 236864f has them).
export const TESTERS = ['johntessier@talenttermite.com', 'tyler@talenttermite.com'];
export const isTester = (email: string | null | undefined) => TESTERS.includes((email ?? '').toLowerCase());

export type Shot = { id: string; thumb: string; web: string };
export type DraftAnswer = { key: string; value: string; sure: boolean; why: string; photos: Shot[] };
export type Look = { kind: string; what: string; photos: Shot[] };
export type PhotoCheck = {
  address: string; // the home these photos belong to: another address drops the check
  at: string; project: { id: string; name: string; url: string | null };
  day: string; taken: number; read: number; // photos on that day, and how many were read
  answers: DraftAnswer[]; meters: { value: number; photo: Shot }[]; look: Look[];
  ok?: string[]; // disagreements the rep said are right as they are
};
export type CheckState = { status: 'idle' } | { status: 'reading' } | { status: 'error'; note: string };

export const homeKey = (address: string, city: string) => `${address}|${city}`.toLowerCase().replace(/\s+/g, ' ').trim();

export async function readPhotos(address: string, city: string): Promise<PhotoCheck> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Error('No signal. Reading photos needs a connection.');
  const { data, error } = await supabase.functions.invoke('photo-inspection', { body: { address, city } });
  if (error) {
    let msg = error.message;
    try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) msg = b.error; } catch { /* keep message */ }
    throw new Error(msg);
  }
  if (data?.none) throw new Error('No CompanyCam job found at this address.');
  if (data?.empty) throw new Error('The CompanyCam job for this address has no photos yet.');
  return { ...(data as Omit<PhotoCheck, 'address' | 'at'>), address: homeKey(address, city), at: new Date().toISOString() };
}

/** The check, only if it is for this home. */
export const checkFor = (c: PhotoCheck | undefined, address: string, city: string) =>
  c && c.address === homeKey(address, city) ? c : undefined;

/** The rep takes a drafted answer. A note they already wrote stays; a finding starts with what the photos show. */
export function takeAnswer(answers: Answers, d: DraftAnswer): Answers {
  const note = answers[d.key]?.note?.trim() ? answers[d.key].note : isNegative(d.key, { value: d.value }) ? d.why : undefined;
  return { ...answers, [d.key]: { value: d.value, note } };
}

export type Conflict = { id: string; title: string; form: string; why: string; shots: Shot[]; onForm: boolean };

export const LOOK_TITLE: Record<string, string> = { termites: 'Possible termite signs', plumbing: 'Possible plumbing problem', other: 'Look at this' };

/** What the photos show that the form doesn't. Only problems count: when the rep found more than the photos show, the rep
 *  was there. Encapsulated is left out, since "partly" is a judgment call. A changed answer gets a new id, so it asks again. */
export function conflicts(c: PhotoCheck | undefined, answers: Answers, label: (key: string) => string): Conflict[] {
  if (!c) return [];
  const out: Conflict[] = [];
  for (const d of c.answers) {
    const mine = answers[d.key]?.value ?? '';
    if (d.key === 'crawl_encapsulated' || mine === d.value || !isNegative(d.key, { value: d.value })) continue;
    out.push({ id: `${d.key}:${mine}`, title: `${label(d.key)}: photos show ${d.value}`, form: mine || 'not answered', why: d.why, shots: d.photos, onForm: true });
  }
  const top = c.meters.length ? c.meters.reduce((a, b) => (b.value > a.value ? b : a)) : null;
  const max = maxMoisture(answers);
  if (top && (max == null || (top.value >= WOOD_MOISTURE_PCT && max < WOOD_MOISTURE_PCT)))
    out.push({ id: `moisture:${max ?? ''}`, title: `Wood moisture: a meter photo shows ${top.value}%`, form: max == null ? 'no reading' : `highest reading ${max}%`, why: '', shots: [top.photo], onForm: true });
  const termites = ['crawl_termites', 'attic_termites'].some(k => answers[k]?.value === 'Yes');
  c.look.forEach(l => {
    if (l.kind === 'termites' && termites) return;
    out.push({ id: `look:${l.kind}:${l.photos[0]?.id}`, title: LOOK_TITLE[l.kind] ?? LOOK_TITLE.other, form: l.kind === 'termites' ? answers.crawl_termites?.value || 'not answered' : '', why: l.what, shots: l.photos, onForm: l.kind === 'termites' });
  });
  return out;
}
export const openConflicts = (c: PhotoCheck | undefined, list: Conflict[]) => list.filter(x => !(c?.ok ?? []).includes(x.id));

/** "Dec 18, 2026" from the visit's date. */
export const visitDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' });
/** Days between the visit in the photos and now, for a heads-up when they are from an old visit. */
export const visitAge = (d: string, now = Date.now()) => Math.floor((now - Date.parse(`${d}T12:00:00Z`)) / 86400000);
