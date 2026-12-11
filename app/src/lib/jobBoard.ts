// Job board after "sold" (Nathan 2026-12-11). Pure helpers + load/save for job_progress.
// Stages run sold -> ready -> scheduled -> in_progress -> closed -> costed. Nathan 2026-12-11: no Materials stage;
// each job card has a Materials dropdown (the job's materials list) instead.
// "Ready" means nothing blocks scheduling: financing approved (finance jobs), deposit in (when one is due),
// permit in hand (when any item needs one).
import { supabase } from './supabase';

export const STAGES = ['sold', 'ready', 'scheduled', 'in_progress', 'closed', 'costed'] as const;
export type Stage = typeof STAGES[number];
export const STAGE_LABEL: Record<Stage, string> = {
  sold: 'Sold', ready: 'Ready to schedule', scheduled: 'Scheduled',
  in_progress: 'In progress', closed: 'Closed out', costed: 'Costed',
};

export type CheckKey = 'financing' | 'deposit' | 'permit';
export const CHECK_LABEL: Record<CheckKey, string> = {
  financing: 'Financing approved', deposit: 'Deposit received', permit: 'Permit in hand',
};
export type Checklist = Partial<Record<CheckKey, boolean>>;

export type Progress = {
  proposal_id: string; stage: Stage; stage_times: Partial<Record<Stage, string>>; checklist: Checklist;
  scheduled_date: string | null; notes: string | null;
};
/** What the job needs, from its proposal. */
export type Needs = { financing: boolean; deposit: boolean; permit: boolean };

/** Checklist items that apply to this job, in working order. */
export function checksFor(n: Needs): CheckKey[] {
  const out: CheckKey[] = [];
  if (n.financing) out.push('financing');
  if (n.deposit) out.push('deposit');
  if (n.permit) out.push('permit');
  return out;
}

/** What still blocks scheduling (empty = ready). */
export function blockers(n: Needs, c: Checklist): string[] {
  return checksFor(n).filter(k => !c[k]).map(k => CHECK_LABEL[k]);
}

/** The next stage, or null at the end. Moving past "ready" needs no blockers; past "scheduled" needs a date. */
export function nextStage(p: Pick<Progress, 'stage' | 'scheduled_date'>, n: Needs, c: Checklist): { stage: Stage | null; why?: string } {
  const i = STAGES.indexOf(p.stage);
  if (i < 0 || i === STAGES.length - 1) return { stage: null };
  const to = STAGES[i + 1];
  if (STAGES.indexOf(to) >= STAGES.indexOf('scheduled')) {
    const b = blockers(n, c);
    if (b.length && STAGES.indexOf(p.stage) < STAGES.indexOf('scheduled')) return { stage: null, why: `Still needed: ${b.join(', ')}` };
  }
  if (to === 'in_progress' && !p.scheduled_date) return { stage: null, why: 'Add the scheduled date first' };
  if (to === 'closed') return { stage: null, why: 'Moves when the crew lead sends the close-out' };
  return { stage: to };
}

/** The stage a job should sit in automatically once its checklist is done (never moves a job backwards). */
export function autoStage(stage: Stage, n: Needs, c: Checklist): Stage {
  return stage === 'sold' && blockers(n, c).length === 0 ? 'ready' : stage;
}

/** Whole days since the job reached its current stage. */
export function daysInStage(p: Pick<Progress, 'stage' | 'stage_times'>, now = new Date()): number | null {
  const t = p.stage_times[p.stage];
  if (!t) return null;
  return Math.max(0, Math.floor((now.getTime() - new Date(t).getTime()) / 86_400_000));
}

/** Days a job may sit in a stage before the board marks it late. */
export const STAGE_LIMIT_DAYS: Partial<Record<Stage, number>> = { sold: 7, ready: 5, closed: 7 };

export async function loadProgress(ids: string[]): Promise<Map<string, Progress>> {
  const m = new Map<string, Progress>();
  if (!supabase || !ids.length) return m;
  const { data, error } = await supabase.from('job_progress').select('proposal_id,stage,stage_times,checklist,scheduled_date,notes').in('proposal_id', ids);
  if (error) throw new Error(error.message);
  for (const r of (data ?? []) as Progress[]) m.set(r.proposal_id, { ...r, stage_times: r.stage_times ?? {}, checklist: r.checklist ?? {} });
  return m;
}

export async function saveProgress(p: Progress) {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { error } = await supabase.from('job_progress').upsert({
    proposal_id: p.proposal_id, stage: p.stage, checklist: p.checklist, scheduled_date: p.scheduled_date, notes: p.notes,
  });
  if (error) throw new Error(error.message);
}

/** Needs per proposal: payment method, down payment, permit items. */
export async function loadNeeds(ids: string[]): Promise<Map<string, Needs>> {
  const m = new Map<string, Needs>();
  if (!supabase || !ids.length) return m;
  const [p, l] = await Promise.all([
    supabase.from('proposals').select('id,payment_method,down_payment_amount').in('id', ids),
    supabase.from('proposal_lines').select('proposal_id,qty,price_items(permit_required)').in('proposal_id', ids),
  ]);
  const permit = new Set<string>();
  for (const r of (l.data ?? []) as unknown as { proposal_id: string; qty: number; price_items: { permit_required: boolean } | null }[])
    if (Number(r.qty) > 0 && r.price_items?.permit_required) permit.add(r.proposal_id);
  for (const r of (p.data ?? []) as { id: string; payment_method: string | null; down_payment_amount: number | string | null }[])
    m.set(r.id, { financing: (r.payment_method ?? '').startsWith('financ'), deposit: Number(r.down_payment_amount ?? 0) > 0, permit: permit.has(r.id) });
  return m;
}

/** A sold job's materials list for the office: what to order, no costs (costs stay admin-only). */
export type JobMaterials = { rows: { material: string; unit: string; order: number; for_items: string[] }[]; no_recipe: string[]; draft: boolean };
export async function loadMaterials(ids: string[]): Promise<Map<string, JobMaterials>> {
  const m = new Map<string, JobMaterials>();
  if (!supabase || !ids.length) return m;
  const { data, error } = await supabase.rpc('job_materials', { pids: ids });
  if (error) throw new Error(error.message);
  for (const r of (data ?? []) as ({ proposal_id: string } & JobMaterials)[])
    m.set(r.proposal_id, { rows: r.rows ?? [], no_recipe: r.no_recipe ?? [], draft: !!r.draft });
  return m;
}
