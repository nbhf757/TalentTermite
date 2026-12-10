// Past-work photos (Nathan 2026-12-10). The office drops photos into the SharePoint folders under
// "03. Operations/Proposal Photos for Sales App"; the server copies them into the app every 15 minutes.
// Each folder goes with a type of work. When that work is on a proposal, its photos go on an "Our past work" page
// (the rep can turn a folder off), and reps can flip through every folder on the iPad.
// Folder numbers are what count: "1 Good encapsulation" is folder 1 even if the words change.
// Keep in step with supabase/functions/sync-past-work/index.ts (FOLDER_KEYS).
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export type FolderKey = 'encap' | 'beam_before' | 'beam_after' | 'piers' | 'dehu' | 'drainage' | 'fungus' | 'videos' | 'dehu_stats';
export type Folder = { key: FolderKey; n: number; label: string; match: RegExp | null; group: string };

export const FOLDERS: Folder[] = [
  { key: 'encap', n: 1, label: 'Encapsulation', match: /encapsulation|vapor barrier/i, group: 'encap' },
  { key: 'beam_before', n: 2, label: 'Beams: before', match: /\bbeam\b|sill plate|rim joist|floor joist/i, group: 'beam' },
  { key: 'beam_after', n: 3, label: 'Beams: after', match: /\bbeam\b|sill plate|rim joist|floor joist/i, group: 'beam' },
  { key: 'piers', n: 4, label: 'Strong posts and piers', match: /pier|strong post/i, group: 'piers' },
  { key: 'dehu', n: 5, label: 'Dehumidifier installs', match: /dehumidifier(?! maintenance)/i, group: 'dehu' },
  { key: 'drainage', n: 6, label: 'Drainage and sump pumps', match: /drain|sump/i, group: 'drainage' },
  { key: 'fungus', n: 7, label: 'Fungus on wood, before and after cleaning', match: /fungus|ycs|wood cleaner/i, group: 'fungus' },
  { key: 'videos', n: 8, label: 'Videos', match: null, group: 'videos' },             // viewer only: a PDF can't play video
  { key: 'dehu_stats', n: 9, label: 'Why dehumidifiers: stats and graphics', match: /dehumidifier(?! maintenance)/i, group: 'dehu_stats' },
];
export const folderByKey = (k: string) => FOLDERS.find(f => f.key === k);

/** Groups shown on the proposal page, in order: beam before and after go together as one group. */
export const GROUP_LABEL: Record<string, string> = {
  encap: 'Encapsulation', beam: 'Beam replacement: before and after', piers: 'Strong posts and piers', dehu: 'Dehumidifier installs',
  drainage: 'Drainage and sump pumps', fungus: 'Fungus on wood: before and after cleaning', dehu_stats: 'Why a dehumidifier',
};

/** Photo groups that go with the work quoted (price item names), in folder order. */
export function matchGroups(itemNames: string[]): string[] {
  const out: string[] = [];
  for (const f of FOLDERS) if (f.match && itemNames.some(n => f.match!.test(n)) && !out.includes(f.group)) out.push(f.group);
  return out;
}

export type Photo = { id: string; folder_key: FolderKey; name: string; kind: 'image' | 'video'; storage_path: string; sp_modified: string | null };
export const MAX_PER_FOLDER = 4;

/** Caption from the file name (the office names files): "Job 1 before - fungus on joist.jpg" -> "Before - fungus on joist". */
export function captionOf(name: string): string {
  const t = name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/^job\s*\d+\s*/i, '').replace(/[_]+/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}
const isBefore = (p: Photo) => /\bbefore\b/i.test(p.name);
const isAfter = (p: Photo) => /\b(after|during)\b/i.test(p.name);
const jobOf = (p: Photo) => p.name.match(/^job\s*(\d+)/i)?.[1] ?? '';
const newest = (a: Photo, b: Photo) => (b.sp_modified ?? '').localeCompare(a.sp_modified ?? '') || a.name.localeCompare(b.name);

/** Up to n photos from one folder. When the files are named before/after, show a before/after set (same job when the
 *  names say "Job 1 ..."), befores first; otherwise the newest. */
export function pickFolder(list: Photo[], n: number): Photo[] {
  const imgs = list.filter(p => p.kind === 'image').sort(newest);
  const bef = imgs.filter(isBefore), aft = imgs.filter(p => !isBefore(p) && isAfter(p));
  if (!bef.length || !aft.length) return imgs.slice(0, n);
  const half = Math.ceil(n / 2);
  const score = (j: string) => Math.min(half, bef.filter(p => jobOf(p) === j).length) + Math.min(half, aft.filter(p => jobOf(p) === j).length);
  const job = [...new Set(bef.map(jobOf))].filter(j => j && aft.some(p => jobOf(p) === j)).sort((x, y) => score(y) - score(x))[0];
  const b = job ? bef.filter(p => jobOf(p) === job) : bef, a = job ? aft.filter(p => jobOf(p) === job) : aft;
  const pick = [...b.slice(0, Math.max(half, n - a.length)), ...a].slice(0, n);
  const byName = (x: Photo, y: Photo) => x.name.localeCompare(y.name);
  return [...pick.filter(isBefore).sort(byName), ...pick.filter(p => !isBefore(p)).sort(byName)];
}

/** What goes in the proposal: per matched group (minus the ones the rep turned off), photos from each folder. */
export function pastWorkForDoc(photos: Photo[], groups: string[], off: string[] = []) {
  return groups.filter(g => !off.includes(g)).map(g => {
    const folders = FOLDERS.filter(f => f.group === g);
    const pair = folders.length > 1;
    const items = folders.flatMap(f => pickFolder(photos.filter(p => p.folder_key === f.key), pair ? 2 : MAX_PER_FOLDER).map(p => {
      const c = captionOf(p.name);
      if (!pair) return { path: p.storage_path, caption: c };
      const tag = f.key.endsWith('before') ? 'Before' : 'After';
      return { path: p.storage_path, caption: /^(before|after)\b/i.test(c) ? c : `${tag}: ${c}` };
    }));
    return { group: g, title: GROUP_LABEL[g] ?? g, photos: items };
  }).filter(x => x.photos.length);
}
export type PastWorkDoc = ReturnType<typeof pastWorkForDoc>;

const KEY = 'talent.pastwork.v1';
const cached = (): Photo[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Photo[]; } catch { return []; } };

/** All synced photos (list cached on the device; the pictures themselves need signal). */
export function usePastWork(): Photo[] {
  const [list, setList] = useState<Photo[]>(cached);
  useEffect(() => {
    let live = true;
    supabase?.from('past_work_photos').select('id, folder_key, name, kind, storage_path, sp_modified').eq('active', true).order('sp_modified', { ascending: false })
      .then(({ data, error }) => {
        if (!live || error || !data) return;
        setList(data as Photo[]);
        try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* private mode */ }
      });
    return () => { live = false; };
  }, []);
  return list;
}

/** Short-lived links to show the pictures (private bucket). */
export async function photoUrls(paths: string[]): Promise<Record<string, string>> {
  if (!supabase || !paths.length) return {};
  const { data } = await supabase.storage.from('past-work').createSignedUrls(paths, 3600);
  const out: Record<string, string> = {};
  for (const d of data ?? []) if (d.signedUrl && d.path) out[d.path] = d.signedUrl;
  return out;
}
