// Prep steps on Board > Pipeline (Nathan 2026-12-24): what has to happen before a sold job starts. The database decides which
// jobs need which step (view job_prep_status); the office marks them here. Saved in this app only, never in FieldRoutes.
import { supabase } from './supabase';
import { daysBetween, type Job } from './pipeline';

export type PrepStep = {
  subscription_id: string; step: string; label: string; sort: number; owner_id: string | null; owner_name: string | null;
  /** The job needs this step. The others can be added by hand. */
  applies: boolean; status: 'todo' | 'done' | 'na';
  /** Why it counts as done without anyone marking it, such as the electrician being on the schedule. */
  auto: string | null; note: string | null; on_date: string | null; updated_by_name: string | null; updated_at: string | null;
};
export type StepOwner = { step: string; label: string; owner_id: string | null };

/** Steps that need a date rather than a tick. */
export const DATE_STEPS = ['closing'];
/** A closing date can come in after the work, so it never makes a job late. */
const blocksStart = (s: PrepStep) => s.step !== 'closing';
const SOON_DAYS = 3;

export function prepByJob(rows: PrepStep[]): Map<string, PrepStep[]> {
  const m = new Map<string, PrepStep[]>();
  for (const r of [...rows].sort((a, b) => a.sort - b.sort)) m.set(r.subscription_id, [...(m.get(r.subscription_id) ?? []), r]);
  return m;
}

/** Counts and open steps for one job. "soon" = the crew starts within 3 days and something that blocks the start is open. */
export function prepSummary(steps: PrepStep[] | undefined, start?: string | null, today?: string) {
  const need = (steps ?? []).filter(s => s.applies);
  const open = need.filter(s => s.status !== 'done');
  return {
    total: need.length, done: need.length - open.length, open,
    soon: !!start && !!today && daysBetween(today, start) <= SOON_DAYS && open.some(blocksStart),
    closing: need.find(s => s.step === 'closing')?.on_date ?? null,
  };
}

/** Jobs whose next crew day is within 7 days and that still have a step open that should come first. */
export function prepDue(jobs: Pick<Job, 'subscription_id' | 'stage' | 'next_day'>[], prep: Map<string, PrepStep[]>, today: string) {
  let count = 0, steps = 0;
  for (const j of jobs) {
    if ((j.stage !== 'scheduled' && j.stage !== 'in_progress') || !j.next_day || daysBetween(today, j.next_day) > 7) continue;
    const open = prepSummary(prep.get(j.subscription_id)).open.filter(blocksStart).length;
    if (open) { count++; steps += open; }
  }
  return { count, steps };
}

const db = () => { if (!supabase) throw new Error('The app is not connected to the server.'); return supabase; };

export async function loadPrep(subscriptionId?: string): Promise<PrepStep[]> {
  const q = db().from('job_prep_status').select('*').order('sort');
  const { data, error } = await (subscriptionId ? q.eq('subscription_id', subscriptionId) : q.eq('applies', true));
  if (error) throw new Error(error.message);
  return (data ?? []) as PrepStep[];
}

export async function savePrep(subscription_id: string, step: string, v: { status: PrepStep['status']; note?: string | null; on_date?: string | null }) {
  const { error } = await db().from('job_prep').upsert({ subscription_id, step, status: v.status, note: v.note?.trim() || null, on_date: v.on_date || null });
  if (error) throw new Error(error.message);
}

export async function loadOwners() {
  const [steps, staff] = await Promise.all([
    db().from('job_prep_steps').select('step,label,owner_id').order('sort'),
    db().from('profiles').select('id,full_name').in('role', ['office', 'manager', 'admin']).eq('active', true).order('full_name'),
  ]);
  for (const r of [steps, staff]) if (r.error) throw new Error(r.error.message);
  return { steps: (steps.data ?? []) as StepOwner[], staff: (staff.data ?? []) as { id: string; full_name: string }[] };
}

export async function saveOwner(steps: string[], owner_id: string | null) {
  const { error } = await db().from('job_prep_steps').update({ owner_id, updated_at: new Date().toISOString() }).in('step', steps);
  if (error) throw new Error(error.message);
}
