// Past-work photos (Nathan 2026-12-10). The office drops photos into the SharePoint folders under
// "03. Operations/Proposal Photos for Sales App"; the server copies them into the app every 15 minutes.
// Each folder goes with a type of work. When that work is on a proposal, the rep can tap photos from its folder to put
// them right under that item's description (Nathan 2026-12-10: optional, rep picks; none by default), and reps can
// flip through every folder on the iPad.
// Folder numbers are what count: "1 Good encapsulation" is folder 1 even if the words change.
// Keep in step with supabase/functions/sync-past-work/index.ts (FOLDER_KEYS).
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export type FolderKey = 'encap' | 'vapor_taped' | 'vapor_heavy' | 'vapor_staked' | 'beam_before' | 'beam_after' | 'piers' | 'dehu' | 'drainage' | 'fungus' | 'videos' | 'dehu_stats';
export type Folder = { key: FolderKey; n: number; label: string; match: RegExp | null; group: string };

export const FOLDERS: Folder[] = [
  { key: 'encap', n: 1, label: 'Encapsulation', match: /encapsulation/i, group: 'encap' },
  // Each vapor barrier has its own folder, so a 10 mil job never shows a finished encapsulation with wrapped piers
  // (Tyler 2026-12-26). An empty folder offers no photos; it never falls back to another product's.
  { key: 'vapor_taped', n: 10, label: 'Vapor barrier: 10 mil, taped seams', match: /vapor barrier \(10 mil\).*taped/i, group: 'vapor_taped' },
  { key: 'vapor_heavy', n: 11, label: 'Vapor barrier: 45 mil, taped seams', match: /vapor barrier \(45 mil\)/i, group: 'vapor_heavy' },
  { key: 'vapor_staked', n: 12, label: 'Vapor barrier: 10 mil, staked', match: /vapor barrier \(10 mil\)(?!.*taped)/i, group: 'vapor_staked' },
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
  encap: 'Encapsulation', vapor_taped: 'Vapor barrier, 10 mil with taped seams', vapor_heavy: 'Vapor barrier, 45 mil with taped seams',
  vapor_staked: 'Vapor barrier, 10 mil staked', beam: 'Beam replacement: before and after', piers: 'Strong posts and piers', dehu: 'Dehumidifier installs',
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
  // "After" = named after/during first, then anything not marked before (e.g. "Steel posts under new beam").
  const bef = imgs.filter(isBefore), aft = [...imgs.filter(p => !isBefore(p) && isAfter(p)), ...imgs.filter(p => !isBefore(p) && !isAfter(p))];
  if (!bef.length || !aft.length) return imgs.slice(0, n);
  const half = Math.ceil(n / 2);
  const score = (j: string) => Math.min(half, bef.filter(p => jobOf(p) === j).length) + Math.min(half, aft.filter(p => jobOf(p) === j).length);
  const job = [...new Set(bef.map(jobOf))].filter(j => j && aft.some(p => jobOf(p) === j)).sort((x, y) => score(y) - score(x))[0];
  const b = job ? bef.filter(p => jobOf(p) === job) : bef, a = job ? aft.filter(p => jobOf(p) === job) : aft;
  const pick = [...b.slice(0, Math.max(half, n - a.length)), ...a].slice(0, n);
  const byName = (x: Photo, y: Photo) => x.name.localeCompare(y.name);
  return [...pick.filter(isBefore).sort(byName), ...pick.filter(p => !isBefore(p)).sort(byName)];
}

export type DocPhoto = { path: string; caption: string };
export const MAX_PICKS_PER_ITEM = 4;

/** Every photo the rep can choose from for one group, befores first (beams: the before folder, then the after folder). */
export function groupOptions(photos: Photo[], group: string): DocPhoto[] {
  const folders = FOLDERS.filter(f => f.group === group);
  const pair = folders.length > 1;
  return folders.flatMap(f => pickFolder(photos.filter(p => p.folder_key === f.key), 1000).map(p => {
    const c = captionOf(p.name);
    if (!pair) return { path: p.storage_path, caption: c };
    const tag = f.key.endsWith('before') ? 'Before' : 'After';
    return { path: p.storage_path, caption: /^(before|after)\b/i.test(c) ? c : `${tag}: ${c}` };
  }));
}

/** The photo group that goes with one quoted item, with every photo the rep can pick, or null.
 *  Stats and graphics (folder 9) stay in the viewer. */
export function itemOptions(photos: Photo[], itemName: string): { group: string; title: string; photos: DocPhoto[] } | null {
  const f = FOLDERS.find(x => x.match && x.group !== 'dehu_stats' && x.match.test(itemName));
  if (!f) return null;
  const ph = groupOptions(photos, f.group);
  return ph.length ? { group: f.group, title: GROUP_LABEL[f.group] ?? f.group, photos: ph } : null;
}

/** Photos the rep picked for one item (Nathan 2026-12-10: optional, rep chooses which). None by default. Picks that
 *  are no longer in SharePoint drop out; at most MAX_PICKS_PER_ITEM, in the order shown. */
export function pickedForItem(photos: Photo[], itemName: string, picks: string[] | undefined): DocPhoto[] {
  if (!picks?.length) return [];
  const o = itemOptions(photos, itemName);
  return o ? o.photos.filter(p => picks.includes(p.path)).slice(0, MAX_PICKS_PER_ITEM) : [];
}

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
