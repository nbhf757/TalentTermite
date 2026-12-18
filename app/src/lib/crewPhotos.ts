// Before/after photos in CompanyCam (Nathan 2026-12-15: photo prompts before Done; photos go to CompanyCam, where the
// past-work photos already come from). The app never stores photos: it checks CompanyCam for today's photos at each job
// (edge function crew-photos) and opens the CompanyCam camera on that job.
import { supabase } from './supabase';

export type JobPhotos = { photos: number; first: string | null; last: string | null; url: string | null; camera: string | null } | { none: true };
export type PhotoData = { day: string; jobs: Record<string, JobPhotos> };

/** Minutes between the first and last photo for them to count as a "before" and an "after". Once the job is finished,
 *  10 minutes is enough: a short job (a 30-minute dehumidifier check) can't have photos 30 minutes apart (William, Dec 18). */
export const AFTER_GAP_MIN = 30;
export const AFTER_GAP_DONE_MIN = 10;

export type PhotoState = { before: boolean; after: boolean; noJob: boolean; text: string };

/** Before = any photo at the job today; after = another photo 30+ minutes after the first (10+ once the job is done). */
export function photoState(p: JobPhotos | undefined, finished: boolean): PhotoState | null {
  if (!p) return null;
  if ('none' in p) return { before: false, after: false, noJob: true, text: 'No CompanyCam job at this address yet. Open CompanyCam and start one.' };
  const before = p.photos > 0;
  const gap = p.first && p.last ? (new Date(p.last).getTime() - new Date(p.first).getTime()) / 60000 : 0;
  const after = p.photos >= 2 && gap >= (finished ? AFTER_GAP_DONE_MIN : AFTER_GAP_MIN);
  const text = after ? 'Before and after photos are in CompanyCam.'
    : before ? (finished ? 'Still need after photos.' : 'Before photos in. Take after photos when you finish.')
    : finished ? 'No photos in CompanyCam today. Take before and after photos.' : 'Take before photos when you get there.';
  return { before, after, noJob: false, text };
}

export const fmtClock = (iso: string | null) => iso
  ? new Date(iso).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }) : '';

export async function loadPhotos(crew?: string): Promise<PhotoData> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.functions.invoke('crew-photos', { body: crew ? { crew } : {} });
  if (error) throw new Error(error.message);
  if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error);
  return data as PhotoData;
}
