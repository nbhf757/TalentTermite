// Leads by source (Nathan 2026-12-15, modeled on Heartwood FieldView's Leads page): what each lead source costs and returns.
// Read-only copy of FieldRoutes made nightly by the sales-sync edge function (mode 'leads'):
//  - a lead = a FieldRoutes customer added in the period; its source is FieldRoutes' customer source, grouped into channels
//    by public.lead_channel() (realty names -> Real estate agents, Purchased Lead -> LeadLaunch, ...);
//  - booked = a sales or WDI appointment within 90 days; quoted = a proposal sent (app, SmarterLaunch, ArcSite);
//  - sold = a FieldRoutes subscription with a value within 180 days, not cancelled before any work (public.lead_list).
// Spend = public.lead_spend, one row per month and channel, loaded from QuickBooks "Advertising and Promotion" by vendor.
// A 'per_lead' row holds a price per lead instead (prepaid purchased leads), so spend follows the leads actually delivered.
import { supabase } from './supabase';

export type LeadRow = {
  customer_id: string; added_on: string; source: string | null; channel: string; name: string | null; city: string | null;
  zip: string | null; commercial: boolean | null; status: string | null;
  booked_on: string | null; booked_type: string | null; quoted_on: string | null; quoted_amount: number | null;
  sold_on: string | null; sold_value: number; sold_count: number;
};
export type SpendRow = { month: string; channel: string; amount: number; how: 'manual' | 'qbo' | 'windsor' | 'per_lead'; note: string | null };
export type ChannelStat = {
  channel: string; leads: number; booked: number; quoted: number; sold: number; soldValue: number;
  bookRate: number | null; soldPerLead: number | null; soldPerQuoted: number | null; daysToSale: number | null;
  spend: number | null; costPerLead: number | null; costPerBooked: number | null; costPerSale: number | null; returnPerDollar: number | null;
};

/** Spend that pays for marketing with no lead source of its own (print, signs, wraps, email). Shown below the table, not as a source. */
export const UNATTRIBUTED = 'Brand & print (no lead source)';
/** Barnett Enterprise Group's fee also pays for work that isn't new leads (setting appointments for existing customers, back-office AI;
 *  Nathan 2026-12-16). The part not charged to "Talent AI (Barnett)" leads is booked under this channel and shown below the table. */
export const BARNETT_SERVICES = 'Barnett (services)';
/** Spend channels that are not lead sources: left out of the source rows and "Paid sources", counted in "All sources". */
export const OVERHEAD = [BARNETT_SERVICES, UNATTRIBUTED];

export type LeadPeriodKey = 'this_month' | 'last_month' | 'last_3' | 'last_6' | 'ytd';
export const LEAD_PERIODS: { key: LeadPeriodKey; label: string }[] = [
  { key: 'this_month', label: 'This month' }, { key: 'last_month', label: 'Last month' }, { key: 'last_3', label: 'Last 3 months' },
  { key: 'last_6', label: 'Last 6 months' }, { key: 'ytd', label: 'Year to date' },
];

const monthStart = (y: number, m: number) => { const d = new Date(Date.UTC(y, m - 1, 1, 12)); return d.toISOString().slice(0, 10); };
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0, 12)).toISOString().slice(0, 10);

/** Whole months only, so monthly ad spend lines up with the leads. The current month runs to `today`. */
export function leadPeriodRange(key: LeadPeriodKey, today: string): { from: string; to: string } {
  const [y, m] = today.split('-').map(Number);
  const back = (n: number) => { const d = new Date(Date.UTC(y, m - 1 - n, 1, 12)); return [d.getUTCFullYear(), d.getUTCMonth() + 1] as const; };
  if (key === 'this_month') return { from: monthStart(y, m), to: today };
  if (key === 'last_month') { const [py, pm] = back(1); return { from: monthStart(py, pm), to: lastDay(py, pm) }; }
  if (key === 'last_3') { const [py, pm] = back(2); return { from: monthStart(py, pm), to: today }; }
  if (key === 'last_6') { const [py, pm] = back(5); return { from: monthStart(py, pm), to: today }; }
  return { from: monthStart(y, 1), to: today };
}

const ratio = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);
const per = (a: number | null, b: number) => (a != null && b > 0 ? a / b : null);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const a = [...xs].sort((p, q) => p - q); const k = Math.floor(a.length / 2);
  return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2;
};
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);

/** Spend per channel for the months in [from, to]. per_lead rows = price x leads of that channel added that month. */
export function spendByChannel(spend: SpendRow[], leads: LeadRow[], from: string, to: string): Map<string, number> {
  const out = new Map<string, number>();
  const fromM = from.slice(0, 7); const toM = to.slice(0, 7);
  for (const s of spend) {
    const m = s.month.slice(0, 7);
    if (m < fromM || m > toM) continue;
    const amt = s.how === 'per_lead'
      ? Number(s.amount) * leads.filter(l => l.channel === s.channel && l.added_on.slice(0, 7) === m).length
      : Number(s.amount);
    out.set(s.channel, (out.get(s.channel) ?? 0) + amt);
  }
  return out;
}

function stat(channel: string, ls: LeadRow[], spend: number | null): ChannelStat {
  const booked = ls.filter(l => l.booked_on).length;
  const quoted = ls.filter(l => l.quoted_on).length;
  const soldRows = ls.filter(l => l.sold_count > 0);
  const soldValue = soldRows.reduce((t, l) => t + Number(l.sold_value), 0);
  const sold = soldRows.length;
  return {
    channel, leads: ls.length, booked, quoted, sold, soldValue,
    bookRate: ratio(booked, ls.length), soldPerLead: ratio(sold, ls.length), soldPerQuoted: ratio(soldRows.filter(l => l.quoted_on).length, quoted),
    daysToSale: median(soldRows.filter(l => l.sold_on).map(l => Math.max(0, days(l.added_on, l.sold_on!)))),
    spend, costPerLead: per(spend, ls.length), costPerBooked: per(spend, booked), costPerSale: per(spend, sold),
    returnPerDollar: spend != null && spend > 0 ? soldValue / spend : null,
  };
}

/** One row per channel: paid channels first (most spend first), then the rest by lead count. Plus a total and the unattributed spend. */
export function summarizeLeads(leads: LeadRow[], spend: SpendRow[], from: string, to: string) {
  const inRange = leads.filter(l => l.added_on >= from && l.added_on <= to);
  const sp = spendByChannel(spend, inRange, from, to);
  const channels = new Set<string>([...inRange.map(l => l.channel), ...[...sp.keys()].filter(c => !OVERHEAD.includes(c))]);
  const rows = [...channels].map(c => stat(c, inRange.filter(l => l.channel === c), sp.has(c) ? sp.get(c)! : null));
  rows.sort((a, b) => ((b.spend ?? 0) > 0 ? 1 : 0) - ((a.spend ?? 0) > 0 ? 1 : 0) || (b.spend ?? 0) - (a.spend ?? 0) || b.leads - a.leads || a.channel.localeCompare(b.channel));
  const paid = rows.filter(r => (r.spend ?? 0) > 0);
  const paidLeads = inRange.filter(l => paid.some(p => p.channel === l.channel));
  const paidSpend = paid.reduce((t, r) => t + (r.spend ?? 0), 0);
  const overhead = OVERHEAD.map(channel => ({ channel, amount: sp.get(channel) ?? 0 })).filter(o => o.amount > 0);
  const unattributed = overhead.reduce((t, o) => t + o.amount, 0);
  return {
    rows,
    paidTotal: stat('Paid sources', paidLeads, paidSpend),
    total: stat('All sources', inRange, paidSpend + unattributed),
    unattributed,
    overhead,
    leads: inRange,
  };
}

async function all<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await build(i, i + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

export async function loadLeads(from: string, to: string) {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const sb = supabase;
  const [leads, spend, synced] = await Promise.all([
    all<LeadRow>((a, b) => sb.from('lead_list').select('*').gte('added_on', from).lte('added_on', to).order('added_on', { ascending: false }).range(a, b)),
    all<SpendRow>((a, b) => sb.from('lead_spend').select('month,channel,amount,how,note').gte('month', `${from.slice(0, 7)}-01`).lte('month', to).range(a, b)),
    sb.from('lead_customers').select('synced_at').order('synced_at', { ascending: false }).limit(1),
  ]);
  return { leads, spend, syncedAt: synced.data?.[0]?.synced_at as string | undefined };
}

/** Admin only (RLS): set one month's spend for a channel. */
export async function saveSpend(month: string, channel: string, amount: number, how: SpendRow['how'], note: string | null) {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from('lead_spend').upsert({ month, channel, amount, how, note, updated_by: u.user?.email ?? null, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}
