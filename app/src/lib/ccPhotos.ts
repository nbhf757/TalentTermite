// CompanyCam photos of this property in the proposal flow (Nathan 2026-12-21): the rep or inspector sees the photos
// already in CompanyCam for the customer's address and checks the ones to put on the proposal. Checked photos are copied
// (edge function cc-property-photos) into the rep's own rep-photos folder and become ordinary "Photos for the customer",
// with the CompanyCam note as the starting note. Nothing is written to CompanyCam.
import { supabase } from './supabase';
import { MAX_REP_PHOTOS, type RepPhoto } from './repPhotos';

export type CcProject = { id: string; name: string; url: string | null; address: string };
export type CcPhoto = { id: string; at: string; by: string; note: string; thumb: string; web: string };
export type CcList = { none: true } | { project: CcProject; photos: CcPhoto[] };

async function call<T>(body: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Error('No signal. CompanyCam photos need a connection.');
  const { data, error } = await supabase.functions.invoke('cc-property-photos', { body });
  const msg = (data as { error?: string } | null)?.error;
  if (msg) throw new Error(msg);
  if (error) throw new Error(error.message);
  return data as T;
}

export const listByAddress = (address: string, city: string) => call<CcList>({ action: 'list', address, city });
export const listByProject = (project_id: string) => call<CcList>({ action: 'list', project_id });
export const searchProjects = (query: string) => call<{ projects: CcProject[] }>({ action: 'search', query }).then(r => r.projects);

/** Copies the checked photos and returns them as rep photos (already uploaded), in the order they were checked. */
export async function importPhotos(projectId: string, ids: string[]): Promise<RepPhoto[]> {
  const r = await call<{ photos: { id: string; path: string; note: string; cc: string }[] }>({ action: 'import', project_id: projectId, photo_ids: ids });
  return r.photos.map(p => ({ id: p.id, path: p.path, note: p.note, cc: p.cc }));
}

/** How many more photos fit on the proposal. */
export const roomLeft = (list: RepPhoto[] | undefined) => Math.max(0, MAX_REP_PHOTOS - (list ?? []).length);

/** Toggle a photo's check, never past the room left. Returns the new checked list (order = order tapped). */
export function toggle(checked: string[], id: string, room: number): string[] {
  if (checked.includes(id)) return checked.filter(x => x !== id);
  return checked.length >= room ? checked : [...checked, id];
}

/** Group label for the picker: "Dec 18, 2026 · Ricky Schmitt". Photos come newest first. */
export const dayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' });

export function groupByDay(photos: CcPhoto[]): { day: string; photos: CcPhoto[] }[] {
  const out: { day: string; photos: CcPhoto[] }[] = [];
  for (const p of photos) {
    const d = dayLabel(p.at);
    const g = out[out.length - 1];
    if (g?.day === d) g.photos.push(p); else out.push({ day: d, photos: [p] });
  }
  return out;
}
