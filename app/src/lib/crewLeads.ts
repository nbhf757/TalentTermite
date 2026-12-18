// Crew upsell leads (William Silva's feedback, Dec 18 2026; Nathan picked "Lead button + pest-tech pay"). While on a
// job, the crew lead logs work the customer asks about. It goes in the same lead list as the pest techs' leads (office:
// Sales > Tech leads, email to the office, booked/sold filled in from FieldRoutes) and pays the same way: $50 for every
// 5 counted leads, plus 10% of a 20% sales credit when one sells. Server: pest_leads (source 'crew'), crew_my_leads().
import { supabase } from './supabase';
import { sendLead, type Pay, type PayRules, type LeadStatus } from './pest';

/** What the customer asked about. Labels must match supabase/functions/pest-lead-alert/email.ts FINDING_LABELS. */
export const CREW_ITEMS: { key: string; label: string }[] = [
  { key: 'u_dehu', label: 'Dehumidifier' },
  { key: 'u_encap', label: 'Encapsulation or better vapor barrier' },
  { key: 'u_drainage', label: 'Drainage or sump pump' },
  { key: 'u_gutters', label: 'Gutters or downspout extensions' },
  { key: 'u_wood', label: 'More wood repair (sill, joists, subfloor)' },
  { key: 'u_piers', label: 'Sagging floor: piers or jack posts' },
  { key: 'u_insulation', label: 'Insulation (crawl or attic)' },
  { key: 'u_vents', label: 'Vent covers or crawl door' },
  { key: 'u_termite', label: 'Termite protection (Sentricon or treatment)' },
  { key: 'u_pest', label: 'Pest control plan' },
  { key: 'u_attic', label: 'Attic work (rodents, ventilation)' },
];
export const crewItemLabel = (k: string) => CREW_ITEMS.find(i => i.key === k)?.label ?? (k === 'other' ? 'Other' : k);

export type CrewLeadRow = { id: string; at: string; customer?: string | null; findings: string[]; status: LeadStatus;
  counts?: boolean | null; not_counted?: string | null; appointment_id?: string | null };
export type CrewLeads = { pay: PayRules; month: Pay; year: Pay; recent: CrewLeadRow[] };

/** The signed-in crew lead's leads and referral pay; null for anyone else. */
export async function loadCrewLeads(): Promise<CrewLeads | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('crew_my_leads');
  if (error) throw new Error(error.message);
  return (data as CrewLeads | null) ?? null;
}

/** Send from a job: the server fills in the customer, address and FieldRoutes customer from the appointment. */
export function sendCrewLead(appointmentId: string, items: string[], note: string, photos: File[]) {
  return sendLead({ stop: { id: appointmentId, status: 0 }, spots: [], findings: items, note, photos });
}

/** "2 leads this month · $50 earned · 3 of 5 toward your next $50" */
export function crewLeadLine(d: CrewLeads, month: string): string {
  const sent = d.recent.filter(r => new Date(r.at).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).slice(0, 7) === month).length;
  const parts = [`${sent} lead${sent === 1 ? '' : 's'} this month`];
  if (d.month.total > 0) parts.push(`$${Math.round(d.month.total)} earned`);
  parts.push(`${d.month.toward_next} of ${d.month.set_size} toward your next $${d.pay.set_pay}`);
  return parts.join(' · ');
}
