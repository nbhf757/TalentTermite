// Job close-out (Nathan 2026-12-02): the crew lead records who worked and their hours, days on site, materials
// actually used, extra work, and rework. This is the measured side of the job P&L. No pay rates are entered here.
import { supabase } from './supabase';

export type CloseoutJob = { proposal_id: string; number: number; brand: string; customer: string; address: string; signed_at: string; closed: boolean; scope: string | null };
export type Worker = { name: string; hours: string };
export type MaterialUse = { material_id: string | null; name: string; unit: string; planned: number | null; qty: string };
export type Closeout = {
  workers: Worker[]; days_on_site: string; materials: MaterialUse[]; dehumidifier_model: string;
  extra_work: string; extra_hours: string; rework: boolean; rework_of_number: string; rework_reason: string; notes: string;
};

export const emptyCloseout = (): Closeout => ({
  workers: [{ name: '', hours: '' }], days_on_site: '1', materials: [], dehumidifier_model: '',
  extra_work: '', extra_hours: '', rework: false, rework_of_number: '', rework_reason: '', notes: '',
});

const num = (s: string) => (s.trim() === '' ? NaN : Number(s));

/** Problems that block saving, in plain words; [] when it can be saved. */
export function closeoutProblems(c: Closeout): string[] {
  const out: string[] = [];
  const named = c.workers.filter(w => w.name.trim());
  if (!named.length) out.push('Add everyone who worked on the job.');
  for (const w of named) if (!(num(w.hours) > 0 && num(w.hours) <= 200)) out.push(`Enter ${w.name.trim()}'s total hours on this job.`);
  if (new Set(named.map(w => w.name.trim().toLowerCase())).size !== named.length) out.push('A person is listed twice.');
  if (!(num(c.days_on_site) > 0 && num(c.days_on_site) <= 60)) out.push('Enter the days on site.');
  for (const m of c.materials) if (m.qty.trim() !== '' && !(num(m.qty) >= 0)) out.push(`${m.name || 'A material'}: amount used must be a number.`);
  if (c.extra_hours.trim() !== '' && !(num(c.extra_hours) >= 0)) out.push('Extra hours must be a number.');
  if (c.rework && !c.rework_reason.trim()) out.push('Say what was being fixed on the return trip.');
  return out;
}

export const totalHours = (c: Closeout) => c.workers.reduce((s, w) => s + (num(w.hours) > 0 ? num(w.hours) : 0), 0);

export function toRow(proposalId: string, c: Closeout) {
  return {
    proposal_id: proposalId,
    workers: c.workers.filter(w => w.name.trim()).map(w => ({ name: w.name.trim(), hours: Number(w.hours) })),
    days_on_site: Number(c.days_on_site),
    materials_used: c.materials.filter(m => m.name.trim() && m.qty.trim() !== '').map(m => ({ material_id: m.material_id, name: m.name.trim(), unit: m.unit, qty: Number(m.qty) })),
    dehumidifier_model: c.dehumidifier_model.trim() || null,
    extra_work: c.extra_work.trim() || null,
    extra_hours: c.extra_hours.trim() === '' ? 0 : Number(c.extra_hours),
    rework: c.rework,
    rework_of_number: c.rework && /^\d+$/.test(c.rework_of_number.trim()) ? Number(c.rework_of_number) : null,
    rework_reason: c.rework ? c.rework_reason.trim() || null : null,
    notes: c.notes.trim() || null,
    updated_at: new Date().toISOString(),
  };
}

const need = () => { if (!supabase) throw new Error('The app is not connected to the server.'); return supabase; };

export async function loadCloseoutJobs(): Promise<CloseoutJob[]> {
  const { data, error } = await need().rpc('closeout_jobs', { days: 120 });
  if (error) throw new Error(error.message);
  return (data ?? []) as CloseoutJob[];
}

export async function loadRoster(): Promise<string[]> {
  const { data } = await need().from('app_settings').select('value').eq('key', 'crew_roster').maybeSingle();
  const names = (data?.value as { names?: unknown } | undefined)?.names;
  return Array.isArray(names) ? names.filter((x): x is string => typeof x === 'string') : [];
}

/** The saved close-out, or a new one with the planned materials filled in. */
export async function loadCloseout(proposalId: string): Promise<{ c: Closeout; saved: boolean }> {
  const db = need();
  const [plan, saved] = await Promise.all([
    db.rpc('closeout_materials', { pid: proposalId }),
    db.from('job_closeout').select('*').eq('proposal_id', proposalId).maybeSingle(),
  ]);
  if (plan.error) throw new Error(plan.error.message);
  const planned = (plan.data ?? []) as { material_id: string; name: string; unit: string; planned: number }[];
  const s = saved.data as Record<string, unknown> | null;
  if (!s) {
    return { saved: false, c: { ...emptyCloseout(), materials: planned.map(p => ({ material_id: p.material_id, name: p.name, unit: p.unit, planned: Number(p.planned), qty: String(Number(p.planned)) })) } };
  }
  const used = (s.materials_used ?? []) as { material_id: string | null; name: string; unit: string; qty: number }[];
  const materials: MaterialUse[] = planned.map(p => {
    const u = used.find(x => x.material_id === p.material_id);
    return { material_id: p.material_id, name: p.name, unit: p.unit, planned: Number(p.planned), qty: u ? String(u.qty) : '' };
  });
  for (const u of used) if (!u.material_id || !planned.some(p => p.material_id === u.material_id))
    materials.push({ material_id: u.material_id, name: u.name, unit: u.unit, planned: null, qty: String(u.qty) });
  const str = (x: unknown) => (x == null ? '' : String(x));
  return {
    saved: true,
    c: {
      workers: ((s.workers ?? []) as { name: string; hours: number }[]).map(w => ({ name: w.name, hours: String(w.hours) })),
      days_on_site: str(s.days_on_site), materials, dehumidifier_model: str(s.dehumidifier_model),
      extra_work: str(s.extra_work), extra_hours: Number(s.extra_hours) ? str(s.extra_hours) : '', rework: !!s.rework,
      rework_of_number: str(s.rework_of_number), rework_reason: str(s.rework_reason), notes: str(s.notes),
    },
  };
}

export async function saveCloseout(proposalId: string, c: Closeout) {
  const { error } = await need().from('job_closeout').upsert(toRow(proposalId, c));
  if (error) throw new Error(error.message);
}
