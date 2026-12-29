// How-to videos in Help (Nathan 2026-12-29). Rows in help_videos, files in the private 'help-videos' bucket. The server
// only returns the videos this login may see; admins get all of them and can add, edit, reorder, hide and remove.
export type HelpVideo = { id: string; title: string; about: string; roles: string[]; file_path: string | null; link: string | null; seconds: number | null; sort: number; active: boolean };

export const MAX_VIDEO = 50 * 1024 * 1024; // matches the bucket limit
export const AUDIENCES: { label: string; roles: string[] }[] = [
  { label: 'Sales reps', roles: ['rep'] },
  { label: 'Office and managers', roles: ['office', 'manager'] },
  { label: 'Crew leads', roles: ['crew'] },
  { label: 'Pest techs', roles: ['pest'] },
  { label: 'Real estate agent reps', roles: ['agent'] },
];

/** "1:37" from seconds. */
export const clock = (s: number | null) => (s == null ? '' : `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`);

/** Who a video is for, in words. No roles = everyone. */
export const audienceText = (roles: string[]) =>
  roles.length === 0 ? 'Everyone' : AUDIENCES.filter(a => a.roles.some(r => roles.includes(r))).map(a => a.label).join(', ') || 'Admins only';

/** Every word typed must be in the title or description. */
export function findVideos(list: HelpVideo[], q: string): HelpVideo[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter(v => words.every(w => `${v.title} ${v.about}`.toLowerCase().includes(w)));
}

/** What is wrong with a picked file, or null when it is fine. */
export function fileProblem(f: { name: string; type: string; size: number }): string | null {
  if (!/\.(mp4|mov|m4v)$/i.test(f.name) && !/^video\/(mp4|quicktime)$/.test(f.type)) return 'Use an MP4 or MOV video.';
  if (f.size > MAX_VIDEO) return `That video is ${Math.ceil(f.size / 1048576)} MB. The limit is 50 MB, so use a smaller copy or paste a link to it.`;
  return null;
}

/** New sort numbers after moving one video up a place. */
export function moveUp(list: HelpVideo[], id: string): { id: string; sort: number }[] {
  const i = list.findIndex(v => v.id === id);
  if (i < 1) return [];
  const next = [...list];
  [next[i - 1], next[i]] = [next[i], next[i - 1]];
  return next.map((v, n) => ({ id: v.id, sort: n })).filter(x => list.find(v => v.id === x.id)!.sort !== x.sort);
}
