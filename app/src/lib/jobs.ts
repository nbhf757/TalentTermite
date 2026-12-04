// Jobs list for the office and owners (Nathan 2026-12-02): every saved proposal, the FieldRoutes ticket it became,
// and (admins only) the estimated margin. Costs come from proposal_costing, which the database fills on every save;
// its row-level security returns nothing to non-admins, so the office sees the list without costs.
import { supabase } from './supabase';

export type Costing = {
  revenue: number; material_cost: number; person_hours: number; labor_cost: number; other_cost: number;
  total_cost: number; margin: number; margin_pct: number | null; complete: boolean;
  missing: { kind: 'material_cost' | 'hours' | 'other_cost'; name: string; note?: string | null }[];
};
export type JobRow = {
  id: string; number: number; status: string; total: number; discount_pct: number; brand: string;
  sent_at: string | null; signed_at: string | null; fr_ticket_id: string | null;
  customer: string; address: string; rep: string; costing: Costing | null;
};
export type CostSettings = { labor_cost_per_person_hour: number; material_tax_pct: number; margin_flag_pct: number };

/** Manager review threshold for discounts (same as the Work screen). */
export const DISCOUNT_FLAG_PCT = 5;

/** Why an admin should look at this job, or [] if nothing stands out. */
export function jobFlags(r: Pick<JobRow, 'discount_pct' | 'costing'>, marginFlagPct: number): string[] {
  const out: string[] = [];
  const m = r.costing?.margin_pct;
  if (m != null && m < marginFlagPct) out.push(`Margin ${m.toFixed(0)}% (under ${marginFlagPct}%)`);
  if (r.discount_pct > DISCOUNT_FLAG_PCT) out.push(`${r.discount_pct}% discount`);
  return out;
}

export const MISSING_TEXT: Record<Costing['missing'][number]['kind'], string> = {
  material_cost: 'no cost for material', hours: 'no hour estimate', other_cost: 'no outside cost',
};

type Raw = Omit<JobRow, 'customer' | 'address' | 'rep' | 'costing' | 'total' | 'discount_pct'> & {
  total: number | string; discount_pct: number | string | null;
  customer: { first_name: string | null; last_name: string | null; address: string | null; city: string | null } | null;
  rep: { full_name: string | null } | null;
};
const num = (x: unknown) => (x == null ? 0 : Number(x));

export async function loadJobs(days = 180): Promise<JobRow[]> {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const { data, error } = await supabase.from('proposals')
    .select('id,number,status,total,discount_pct,brand,sent_at,signed_at,fr_ticket_id,customer:customers(first_name,last_name,address,city),rep:profiles!proposals_rep_id_fkey(full_name)')
    .in('status', ['sent', 'viewed', 'signed']).gte('created_at', since).order('number', { ascending: false }).limit(500);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as Raw[];
  const costs = new Map<string, Costing>();
  if (rows.length) {
    const c = await supabase.from('proposal_costing').select('*').in('proposal_id', rows.map(r => r.id));
    for (const x of (c.data ?? []) as (Record<string, unknown> & { proposal_id: string })[]) {
      costs.set(x.proposal_id, {
        revenue: num(x.revenue), material_cost: num(x.material_cost), person_hours: num(x.person_hours), labor_cost: num(x.labor_cost),
        other_cost: num(x.other_cost), total_cost: num(x.total_cost), margin: num(x.margin),
        margin_pct: x.margin_pct == null ? null : Number(x.margin_pct), complete: !!x.complete, missing: (x.missing ?? []) as Costing['missing'],
      });
    }
  }
  return rows.map(r => ({
    id: r.id, number: r.number, status: r.status, total: num(r.total), discount_pct: num(r.discount_pct), brand: r.brand,
    sent_at: r.sent_at, signed_at: r.signed_at, fr_ticket_id: r.fr_ticket_id,
    customer: `${r.customer?.first_name ?? ''} ${r.customer?.last_name ?? ''}`.trim() || 'Unknown customer',
    address: [r.customer?.address, r.customer?.city].filter(Boolean).join(', '),
    rep: r.rep?.full_name ?? '', costing: costs.get(r.id) ?? null,
  }));
}

export async function loadCostSettings(): Promise<CostSettings | null> {
  if (!supabase) return null;
  const { data } = await supabase.from('cost_settings').select('labor_cost_per_person_hour,material_tax_pct,margin_flag_pct').maybeSingle();
  return data ? { labor_cost_per_person_hour: num(data.labor_cost_per_person_hour), material_tax_pct: num(data.material_tax_pct), margin_flag_pct: num(data.margin_flag_pct) } : null;
}

export async function saveTicket(id: string, ticket: string) {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const t = ticket.trim();
  if (t && !/^\d{1,12}$/.test(t)) throw new Error('The FieldRoutes ticket number is digits only.');
  const { error } = await supabase.from('proposals').update({ fr_ticket_id: t || null }).eq('id', id);
  if (error) throw new Error(error.message);
}
