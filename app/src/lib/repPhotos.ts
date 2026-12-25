// Rep photos (Nathan 2026-12-15): the rep takes or picks a photo of something they saw at this home, adds a short note,
// and it goes on the customer's copy under "What we saw". Regular proposals and the WDI pre-listing report.
// This does not replace CompanyCam; it is only the few photos the rep wants the customer to look at.
//
// The photo is shrunk on the device and kept in IndexedDB (so no signal in the crawl space loses nothing), then uploaded
// to the private 'rep-photos' bucket under the rep's own folder. Work keeps only { id, note, path }. Everything is
// uploaded again (if needed) right before the proposal or report is sent; the server reads the bucket by path.
import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { shrinkPhoto } from './pest';
import type { DocBlock } from './proposalDoc';

export type RepPhoto = {
  id: string;     // "<ms>-<n>": also the file name
  note: string;   // what the customer should see here
  path?: string;  // '<user id>/<id>.jpg' in the 'rep-photos' bucket, once uploaded
  spot?: string;  // id of the mark on the drawing this photo shows, for the 3D view (Nathan 2026-12-24)
  cc?: string;    // CompanyCam photo id, when it was picked from CompanyCam (Nathan 2026-12-21)
};

export const MAX_REP_PHOTOS = 12;
export const NOTE_MAX = 200;
export const BUCKET = 'rep-photos';
export const HEADING = { proposal: 'What We Saw at Your Home', report: 'What We Saw at the Home' } as const;

/** Path the PDF block uses: 'rep/' tells the server which bucket. Keep in step with REP_PATH in the edge functions. */
export const docPath = (p: RepPhoto) => `rep/${p.path}`;
export const REP_DOC_PATH = /^rep\/[0-9a-f-]{36}\/\d{10,16}-\d{1,6}\.jpg$/;

export const newId = (now = Date.now()) => `${now}-${Math.floor(Math.random() * 10000)}`;

/** Smart quotes and dashes the iPad keyboard types, as plain characters the PDF fonts can draw. */
export const plainNote = (s: string) => s
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...')
  .replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX);

/** The "What we saw" section for the customer's copy. Only uploaded photos go on it (the send step uploads them first). */
export function repPhotoBlocks(list: RepPhoto[] | undefined, heading: string): DocBlock[] {
  const up = (list ?? []).filter(p => p.path).slice(0, MAX_REP_PHOTOS);
  if (!up.length) return [];
  return [
    { kind: 'h', text: heading },
    { kind: 'seen', text: '', photos: up.map(p => ({ path: docPath(p), caption: plainNote(p.note) })) },
  ];
}

export const pendingCount = (list: RepPhoto[] | undefined) => (list ?? []).filter(p => !p.path).length;

// ---------- on-device copies (IndexedDB) ----------
const DB = 'talent-rep-photos', STORE = 'photos';
function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await idb();
  return new Promise<T>((res, rej) => {
    const q = fn(db.transaction(STORE, mode).objectStore(STORE));
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
  }).finally(() => db.close());
}
export const getLocal = (id: string) => tx<Blob | undefined>('readonly', s => s.get(id) as IDBRequest<Blob | undefined>).catch(() => undefined);
const putLocal = (id: string, b: Blob) => tx('readwrite', s => s.put(b, id));
export const dropLocal = (id: string) => tx('readwrite', s => s.delete(id)).catch(() => undefined);

/** Shrinks a photo from the camera or library and keeps it on the device. */
export async function keepPhoto(file: File): Promise<RepPhoto> {
  const blob = await shrinkPhoto(file, 1600, 0.8).catch(() => file);
  const p: RepPhoto = { id: newId(), note: '' };
  await putLocal(p.id, blob);
  return p;
}

/** Uploads one photo kept on the device. Returns its bucket path. */
export async function uploadOne(p: RepPhoto): Promise<string> {
  if (p.path) return p.path;
  if (!supabase) throw new Error('The app is not connected to the server.');
  if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Error('No signal');
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error('Sign in again.');
  const blob = await getLocal(p.id);
  if (!blob) throw new Error('This photo is no longer on this device. Remove it and take it again.');
  const path = `${u.user.id}/${p.id}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg' });
  if (error && !/exists|duplicate/i.test(error.message)) throw new Error(error.message); // a retry after a lost reply is fine
  await dropLocal(p.id); // the bucket has it now; keep the iPad's storage small
  return path;
}

/** Before sending: every photo uploaded. Throws (and the send waits) when one can't be. */
export async function ensureUploaded(list: RepPhoto[] | undefined): Promise<RepPhoto[] | undefined> {
  if (!list?.length || !pendingCount(list)) return list;
  const out: RepPhoto[] = [];
  for (const p of list) {
    try { out.push(p.path ? p : { ...p, path: await uploadOne(p) }); }
    catch (e) { throw new Error(`A photo for the customer hasn't uploaded yet (${(e as Error).message}). Try again when you have signal.`); }
  }
  return out;
}

/** A small copy (data URL) for the 3D view on the customer's link, where the private bucket can't be read. Null when it can't be made. */
export async function photoThumb(p: RepPhoto): Promise<string | null> {
  try {
    let b: Blob | undefined = await getLocal(p.id);
    if (!b && p.path && supabase) b = (await supabase.storage.from(BUCKET).download(p.path)).data ?? undefined;
    if (!b) return null;
    const small = await shrinkPhoto(b as File, 720, 0.7);
    return await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = () => rej(r.error); r.readAsDataURL(small); });
  } catch { return null; }
}

/** Pictures for several photos at once, by photo id. */
export function useRepPhotoUrls(list: RepPhoto[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({}), key = list.map(p => `${p.id}:${p.path ?? ''}`).join('|');
  useEffect(() => {
    let gone = false; const made: string[] = [];
    (async () => {
      const out: Record<string, string> = {};
      for (const p of list) {
        const b = await getLocal(p.id);
        if (b) { out[p.id] = URL.createObjectURL(b); made.push(out[p.id]); }
        else if (p.path && supabase) { const { data } = await supabase.storage.from(BUCKET).createSignedUrl(p.path, 3600); if (data?.signedUrl) out[p.id] = data.signedUrl; }
      }
      if (gone) made.forEach(u => URL.revokeObjectURL(u)); else setUrls(out);
    })().catch(() => undefined);
    return () => { gone = true; made.forEach(u => URL.revokeObjectURL(u)); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return urls;
}

/** Picture to show in the app: the copy on this device, or the uploaded one. */
export function useRepPhotoUrl(p: RepPhoto): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let gone = false, obj: string | undefined;
    (async () => {
      const b = await getLocal(p.id);
      if (b) { obj = URL.createObjectURL(b); if (!gone) setUrl(obj); return; }
      if (p.path && supabase) {
        const { data } = await supabase.storage.from(BUCKET).createSignedUrl(p.path, 3600);
        if (!gone && data?.signedUrl) setUrl(data.signedUrl);
      }
    })();
    return () => { gone = true; if (obj) URL.revokeObjectURL(obj); };
  }, [p.id, p.path]);
  return url;
}
