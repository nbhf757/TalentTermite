// Materials used, logged by the crew lead on the job (Nathan 2026-12-15: "an easy way for them to log material usage ... quick
// and tied to the actual work in the job that they're doing"). The sheet lists the job's own work items, each with the
// materials its recipe plans, prefilled with what's left of the plan after other days of the same job. One tap saves "used what
// was planned"; +/- changes a count; "+ Add" puts any other material (or something not on the list) under an item.
// No dollars: the server sends names, units and counts only. Job margin prices the log with the admin-only material costs.
import { supabase } from './supabase';

export type PlanMat = { id: string; name: string; unit: string; planned: number | null };
export type MatItem = { item: string; materials: PlanMat[] };
export type Logged = { for_item: string | null; id: string | null; name: string; unit: string | null; qty: number };
export type Catalog = { id: string; name: string; unit: string }[];
export type VisitMaterials = { items: MatItem[]; logged: Logged[]; other_days: { id: string; qty: number }[]; catalog: Catalog };
/** One counter on the sheet. `id` null = something not in the materials list (typed name). */
export type Row = { key: string; item: string; id: string | null; name: string; unit: string; qty: number; planned: number | null };
/** appointment id -> items logged (0 = "nothing used") */
export type LoggedMap = Record<string, number>;

const OTHER_ITEM = 'Other work';
const rowKey = (item: string, id: string | null, name: string) => `${item}|${id ?? `new:${name.toLowerCase()}`}`;

/** The sheet's counters. Already logged for this visit -> those counts (plus the plan's other materials at 0, so they can be
 *  bumped). Not logged yet -> each planned material at what's left of the plan after other days of this job. */
export function startRows(d: VisitMaterials): Row[] {
  const rows: Row[] = [];
  const left = new Map<string, number>(d.other_days.map(o => [o.id, Number(o.qty)]));
  const fresh = d.logged.length === 0;
  for (const it of d.items) for (const m of it.materials) {
    let qty = 0;
    if (fresh && m.planned != null) {
      const used = left.get(m.id) ?? 0, take = Math.min(used, m.planned);
      left.set(m.id, used - take);
      qty = m.planned - take;
    }
    rows.push({ key: rowKey(it.item, m.id, m.name), item: it.item, id: m.id, name: m.name, unit: m.unit, qty, planned: m.planned });
  }
  for (const l of d.logged) {
    const item = l.for_item ?? OTHER_ITEM, k = rowKey(item, l.id, l.name);
    const r = rows.find(x => x.key === k);
    if (r) r.qty += Number(l.qty);
    else rows.push({ key: k, item, id: l.id, name: l.name, unit: l.unit ?? '', qty: Number(l.qty), planned: null });
  }
  return rows;
}

/** Items in sheet order: the job's items, then any item a log names that the job no longer lists. */
export function sheetItems(d: VisitMaterials, rows: Row[]): string[] {
  const out = d.items.map(i => i.item);
  for (const r of rows) if (!out.includes(r.item)) out.push(r.item);
  if (!out.length) out.push(OTHER_ITEM);
  return out;
}

/** The plan for every material, as counters (what "Used what was planned" saves). */
export function planRows(d: VisitMaterials): Row[] {
  return startRows({ ...d, logged: [] }).filter(r => r.qty > 0);
}

export function hasPlan(d: VisitMaterials): boolean {
  return planRows(d).length > 0;
}

export function addRow(rows: Row[], item: string, m: { id: string | null; name: string; unit: string }, qty = 1): Row[] {
  const k = rowKey(item, m.id, m.name.trim());
  if (rows.some(r => r.key === k)) return rows.map(r => r.key === k ? { ...r, qty: r.qty + qty } : r);
  return [...rows, { key: k, item, id: m.id, name: m.name.trim(), unit: m.unit.trim(), qty, planned: null }];
}

export const bump = (rows: Row[], key: string, by: number): Row[] =>
  rows.map(r => r.key === key ? { ...r, qty: Math.max(0, Math.round((r.qty + by) * 100) / 100) } : r);

export const setQty = (rows: Row[], key: string, qty: number): Row[] =>
  rows.map(r => r.key === key ? { ...r, qty: Math.max(0, Number.isFinite(qty) ? Math.round(qty * 100) / 100 : 0) } : r);

/** What goes to the server: counters above zero. */
export function toSave(rows: Row[]): { for_item: string | null; id: string | null; name: string; unit: string; qty: number }[] {
  return rows.filter(r => r.qty > 0).map(r => ({ for_item: r.item === OTHER_ITEM ? null : r.item, id: r.id, name: r.name, unit: r.unit, qty: r.qty }));
}

/** Short summary for the collapsed card: "6 lumber, 2 screws" style, first few materials. */
export function summary(logged: Logged[]): string {
  if (!logged.length) return 'Nothing used';
  const parts = logged.map(l => `${Number(l.qty)} ${l.name.split(',')[0]}`);
  return parts.length > 3 ? `${parts.slice(0, 3).join(', ')} +${parts.length - 3} more` : parts.join(', ');
}

/** Units for "something else" (what crews actually count in). */
export const OTHER_UNITS = ['each', 'bag', 'box', 'roll', 'sheet', 'gal', 'tube', 'piece', 'ft'];

export async function loadVisitMaterials(appointmentId: string): Promise<VisitMaterials> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.rpc('crew_visit_materials', { p_appointment: appointmentId });
  if (error) throw new Error(error.message);
  return data as VisitMaterials;
}

export async function saveVisitMaterials(appointmentId: string, rows: Row[]): Promise<void> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { error } = await supabase.rpc('crew_log_materials', { p_appointment: appointmentId, p_rows: toSave(rows) });
  if (error) throw new Error(error.message);
}

export async function loadLogged(from: string, to: string, crew?: string): Promise<LoggedMap> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data, error } = await supabase.rpc('crew_materials_logged', { p_from: from, p_to: to, p_crew: crew ?? null });
  if (error) throw new Error(error.message);
  return Object.fromEntries(((data ?? []) as { appointment_id: string; items: number }[]).map(r => [r.appointment_id, r.items]));
}
