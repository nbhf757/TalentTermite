// Agent-only views (Nathan 2026-12-16): Corry Scott and Jared Creech see only their own real estate agent list.
// The list is the weekly NEW real estate agents (no WDI with us in the 365 days before) credited to them in FieldRoutes
// (Corry: "TMR- Corry Special" WDIs), plus agents they claim or add by hand once the office approves.
// Everything comes from public.agent_view(); claims go through agent_claim() and the office decides with agent_claim_decide().
import { supabase } from './supabase';

export type AgentRow = { flag_id: string | null; agent: string; brokerage: string | null; first_day: string; how: 'special' | 'claimed'; wdis: number; last_wdi: string | null };
export type OtherAgent = { flag_id: string; agent: string; brokerage: string | null; first_day: string; credited_to: string | null };
export type Claim = { id: string; created_at: string; agent_name: string; brokerage: string | null; contact: string | null; note: string | null;
  flag_id: string | null; credited_to: string | null; status: 'pending' | 'approved' | 'declined'; decision_note: string | null };
export type PendingClaim = Omit<Claim, 'status' | 'decision_note' | 'flag_id'> & { rep: string };
export type AgentWeek = { week: string; mine: number; all: number };
export type AgentView = { rep: string; is_office: boolean; week_start: string; reps: string[]; weeks: AgentWeek[];
  agents: AgentRow[]; others: OtherAgent[]; claims: Claim[]; pending: PendingClaim[] | null };

export async function loadAgentView(rep?: string): Promise<AgentView> {
  if (!supabase) throw new Error('Not connected');
  const { data, error } = await supabase.rpc('agent_view', rep ? { p_rep: rep } : {});
  if (error) throw new Error(error.message);
  return data as AgentView;
}

export type NewClaim = { agent_name: string; flag_id?: string | null; brokerage?: string; contact?: string; note?: string; rep?: string };
export async function claimAgent(c: NewClaim): Promise<void> {
  if (!supabase) throw new Error('Not connected');
  const { error } = await supabase.rpc('agent_claim', { p_agent_name: c.agent_name, p_flag_id: c.flag_id ?? null, p_brokerage: c.brokerage ?? null,
    p_contact: c.contact ?? null, p_note: c.note ?? null, p_rep: c.rep ?? null });
  if (error) throw new Error(error.message);
}

export async function decideClaim(id: string, ok: boolean, note?: string): Promise<void> {
  if (!supabase) throw new Error('Not connected');
  const { error } = await supabase.rpc('agent_claim_decide', { p_id: id, p_ok: ok, p_note: note ?? null });
  if (error) throw new Error(error.message);
}

const md = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
export const shortDate = md;

/** "This week", "Last week", else "Week of Nov 30". */
export function weekLabel(week: string, thisWeek: string): string {
  if (week === thisWeek) return 'This week';
  const prev = new Date(`${thisWeek}T12:00:00Z`); prev.setUTCDate(prev.getUTCDate() - 7);
  return week === prev.toISOString().slice(0, 10) ? 'Last week' : `Week of ${md(week)}`;
}

/** Agents on the list grouped by the week they became new (newest week first), only weeks that have someone. */
export function byWeek(agents: AgentRow[], weeks: AgentWeek[]): { week: string; agents: AgentRow[] }[] {
  const starts = weeks.map(w => w.week).sort().reverse();
  const out = starts.map(week => ({ week, agents: [] as AgentRow[] }));
  const older: AgentRow[] = [];
  for (const a of agents) {
    const g = out.find(o => a.first_day >= o.week);
    (g ? g.agents : older).push(a);
  }
  return [...out.filter(o => o.agents.length), ...(older.length ? [{ week: 'older', agents: older }] : [])];
}

/** Has this rep already claimed (or is waiting on) this FieldRoutes agent? */
export const alreadyClaimed = (claims: Claim[], flagId: string) => claims.some(c => c.flag_id === flagId && c.status !== 'declined');

export const firstName = (n: string) => n.split(' ')[0];
