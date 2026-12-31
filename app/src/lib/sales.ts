// Sales rep scorecard (Nathan 2026-12-13, modeled on Heartwood FieldView's Sales Reps page). For John's weekly coaching.
// Read-only. Data is a nightly copy of FieldRoutes made by the sales-sync edge function:
//  - inspections = completed Service Inspection / Foundation Inspection / Second Opinion visits on the rep's own route
//    (a repeat visit to the same customer within 90 days counts once);
//  - won = that customer signed anything with a value within 90 days of the visit (FieldRoutes subscription added); close rate = won / inspections;
//  - WDIs = completed WDI (TMR) inspections on the rep's route;
//  - annuals = completed Annual Inspection / Annual Inspection- Sentricon visits on the rep's route, once per home per day. They count
//    as sales appointments (Nathan 2026-12-28) but, like WDIs and sit-downs, not in inspections, won or close rate;
//  - sold $ = subscriptions where FieldRoutes "Sold by" is the rep, by the date they were added (contract value).
//  - quoted = homes sent a proposal in the period (several options for one home count once, Nathan 2026-12-28); quoted $ adds up every option: app proposals plus SmarterLaunch/ArcSite ones (sales_quotes), loaded back to
//    Nov 2025 and refreshed nightly; outside proposals are matched to a rep by name.
// Calls, texts and emails are not reachable, so they are listed as not connected.
import { supabase } from './supabase';

export type Rep = { employee_id: string; name: string; team: string; sort: number };
export type Inspection = { appointment_id: string; day: string; employee_id: string; customer_id: string; type_id: string;
  won_sub: string | null; won_on: string | null; won_value: number | null; days_to_win: number | null; customer_name: string | null; city: string | null };
export type Sold = { subscription_id: string; employee_id: string; sold_on: string; service_type: string | null; value: number;
  initial_status: string | null; last_completed: string | null; customer_name: string | null; city: string | null; customer_id?: string; frequency?: number };
/** A proposal a rep sent: in the app, or in SmarterLaunch/ArcSite (copied daily from the office PC). */
export type Quote = { quote_id: string; source: string; employee_id: string; day: string; amount: number | null; is_open: boolean;
  /** Same value for every option sent to one home. */ home?: string };
/** A completed visit other than an inspection: sit-down, WDI or annual inspection. */
export type SitDown = { employee_id: string; day: string; type_id?: string; customer_id?: string };
/** WDI (TMR) inspection types: every TMR type except 14 TMR Services, which is a follow-up treatment. */
export const WDI_TYPES = ['4', '5', '21', '34', '35', '49', '62', '1496', '1498', '1499'];
/** Annual Inspection and Annual Inspection- Sentricon. */
export const ANNUAL_TYPES = ['1012', '1497'];
const VISIT_TYPES = ['1481', ...ANNUAL_TYPES, ...WDI_TYPES];
export type RepScore = {
  rep: Rep; appts: number; quotedCount: number; quotedValue: number; openValue: number; inspections: number; foundation: number; sitDowns: number; wdis: number; annuals: number; won: number; open: number; closeRate: number | null;
  medianDays: number | null; soldCount: number; soldValue: number; avgSale: number | null; cancelledCount: number; cancelledValue: number; upcoming: number;
};

export type PeriodKey = 'mtd' | 'last_month' | 'last_90' | 'ytd' | 'last_12';
export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: 'mtd', label: 'Month to date' }, { key: 'last_month', label: 'Last month' }, { key: 'last_90', label: 'Last 90 days' },
  { key: 'ytd', label: 'Year to date' }, { key: 'last_12', label: 'Last 12 months' },
];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);

/** First and last day (inclusive, YYYY-MM-DD) of a period, as of `today`. */
export function periodRange(key: PeriodKey, today: string): { from: string; to: string } {
  const [y, m] = today.split('-').map(Number);
  const first = (yy: number, mm: number) => iso(new Date(Date.UTC(yy, mm - 1, 1, 12)));
  if (key === 'mtd') return { from: first(y, m), to: today };
  if (key === 'last_month') { const from = first(m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1); return { from, to: addDays(first(y, m), -1) }; }
  if (key === 'last_90') return { from: addDays(today, -89), to: today };
  if (key === 'ytd') return { from: first(y, 1), to: today };
  // Last 12 months = this month plus the 11 before it.
  return { from: m === 12 ? first(y, 1) : first(y - 1, m + 1), to: today };
}

/** A sale counts against close rate once the customer bought; until 90 days pass with no sale, the inspection is still open. */
export function isOpen(i: Inspection, today: string) { return !i.won_sub && daysBetween(i.day, today) < 90; }

export const median = (xs: number[]) => {
  if (!xs.length) return null;
  const a = [...xs].sort((p, q) => p - q); const k = Math.floor(a.length / 2);
  return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2;
};

/** Cancelled before any work was done (FieldRoutes freezes completed jobs with a cancel date, so those still count as sold). */
export const cancelledBeforeWork = (s: Sold) => s.initial_status === 'Cancelled' && !s.last_completed;

/** Deals, not subscriptions: a job plus a plan signed by the same customer on the same day is one sale. */
export const deals = (s: Sold[]) => new Set(s.map(x => `${x.customer_id ?? x.subscription_id}|${x.sold_on}`)).size;

/** One scorecard row per rep for a period. Close rate = inspections whose customer has signed so far / inspections. Recent ones can still close. */
export function scoreReps(reps: Rep[], ins: Inspection[], sold: Sold[], sits: SitDown[], upcoming: Record<string, number>, today: string,
  quotes: Quote[] = [], openQuotes: Quote[] = []): RepScore[] {
  return reps.map(rep => {
    const q = quotes.filter(x => x.employee_id === rep.employee_id);
    const oq = openQuotes.filter(x => x.employee_id === rep.employee_id && x.is_open);
    const mine = ins.filter(i => i.employee_id === rep.employee_id);
    const won = mine.filter(i => i.won_sub);
    const open = mine.filter(i => isOpen(i, today)).length;
    const s = sold.filter(x => x.employee_id === rep.employee_id);
    const cx = s.filter(cancelledBeforeWork);
    const soldValue = s.reduce((t, x) => t + Number(x.value || 0), 0);
    const soldCount = deals(s);
    const sitDowns = sits.filter(x => x.employee_id === rep.employee_id && (x.type_id ?? '1481') === '1481').length;
    const wdis = sits.filter(x => x.employee_id === rep.employee_id && WDI_TYPES.includes(x.type_id ?? '')).length;
    const annuals = new Set(sits.filter(x => x.employee_id === rep.employee_id && ANNUAL_TYPES.includes(x.type_id ?? '')).map(x => `${x.customer_id}|${x.day}`)).size;
    return {
      // Appointments run (John Tessier 2026-12-21): inspections + sit-downs + WDIs on the rep's route, plus annual inspections (Nathan 2026-12-28).
      rep, appts: mine.length + sitDowns + wdis + annuals, quotedCount: new Set(q.map(x => x.home ?? x.quote_id)).size, quotedValue: q.reduce((t, x) => t + Number(x.amount || 0), 0), openValue: oq.reduce((t, x) => t + Number(x.amount || 0), 0),
      inspections: mine.length, foundation: mine.filter(i => i.type_id === '75').length,
      sitDowns, wdis, annuals,
      won: won.length, open, closeRate: mine.length ? Math.round((100 * won.length) / mine.length) : null,
      medianDays: median(won.map(i => Number(i.days_to_win ?? 0))),
      soldCount, soldValue, avgSale: soldCount ? Math.round(soldValue / soldCount) : null,
      cancelledCount: cx.length, cancelledValue: cx.reduce((t, x) => t + Number(x.value || 0), 0), upcoming: upcoming[rep.employee_id] ?? 0,
    };
  });
}

/** Team row: sums, with close rate and median recomputed from the underlying visits (not averaged across reps). */
export function teamRow(rows: RepScore[], ins: Inspection[], today: string): Omit<RepScore, 'rep'> {
  const ids = new Set(rows.map(r => r.rep.employee_id));
  const mine = ins.filter(i => ids.has(i.employee_id));
  const won = mine.filter(i => i.won_sub);
  const open = mine.filter(i => isOpen(i, today)).length;
  const sum = (k: keyof Omit<RepScore, 'rep'>) => rows.reduce((t, r) => t + Number(r[k] ?? 0), 0);
  const soldCount = sum('soldCount'); const soldValue = sum('soldValue');
  return {
    appts: sum('appts'), quotedCount: sum('quotedCount'), quotedValue: sum('quotedValue'), openValue: sum('openValue'),
    inspections: sum('inspections'), foundation: sum('foundation'), sitDowns: sum('sitDowns'), wdis: sum('wdis'), annuals: sum('annuals'), won: won.length, open,
    closeRate: mine.length ? Math.round((100 * won.length) / mine.length) : null,
    medianDays: median(won.map(i => Number(i.days_to_win ?? 0))), soldCount, soldValue,
    avgSale: soldCount ? Math.round(soldValue / soldCount) : null, cancelledCount: sum('cancelledCount'), cancelledValue: sum('cancelledValue'), upcoming: sum('upcoming'),
  };
}

/** Sold $ by month and rep, for the all-time table. Months newest first. */
export function soldByMonth(reps: Rep[], sold: Sold[]): { month: string; byRep: Record<string, number>; total: number }[] {
  const ids = new Set(reps.map(r => r.employee_id));
  const map = new Map<string, Record<string, number>>();
  for (const s of sold) {
    if (!ids.has(s.employee_id)) continue;
    const m = s.sold_on.slice(0, 7);
    const row = map.get(m) ?? {}; row[s.employee_id] = (row[s.employee_id] ?? 0) + Number(s.value || 0); map.set(m, row);
  }
  return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]))
    .map(([month, byRep]) => ({ month, byRep, total: Object.values(byRep).reduce((t, v) => t + v, 0) }));
}

/** Columns from FieldView's page that Talent's systems can't fill yet, and why. Shown under the table so nobody reads a blank as zero. */
export const NOT_CONNECTED = [
  { col: 'Calls in / out, talk hours, missed calls', why: 'Talent\'s phone system is not connected to anything Claude can read.' },
  { col: 'Texts', why: 'Not in FieldRoutes\' API. The Talent AI texting agent (Barnett) reports its own funnel by email.' },
  { col: 'Emails sent, days left unread', why: 'Each rep\'s mailbox would need to be connected; only Nathan\'s is.' },
];

async function all<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await build(i, i + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

export async function loadScorecard(from: string, to: string, today: string) {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const sb = supabase;
  const { data: reps, error } = await sb.from('sales_reps').select('employee_id,name,team,sort').eq('active', true).order('sort');
  if (error) throw new Error(error.message);
  const ids = (reps ?? []).map(r => r.employee_id);
  const [ins, sold, sits, up, synced, quotes, openQuotes] = await Promise.all([
    all<Inspection>((a, b) => sb.from('sales_inspection_list').select('*').in('employee_id', ids).gte('day', from).lte('day', to).order('day', { ascending: false }).range(a, b)),
    all<Sold>((a, b) => sb.from('sales_rep_sold').select('*').in('employee_id', ids).gte('sold_on', from).lte('sold_on', to).order('sold_on', { ascending: false }).range(a, b)),
    all<SitDown>((a, b) => sb.from('sales_appts').select('employee_id,day,type_id,customer_id').in('employee_id', ids).eq('status', 1).in('type_id', VISIT_TYPES).gte('day', from).lte('day', to).range(a, b)),
    all<{ employee_id: string }>((a, b) => sb.from('sales_appts').select('employee_id').in('employee_id', ids).eq('status', 0).gte('day', today).in('type_id', ['31', '75', '57', ...VISIT_TYPES]).range(a, b)),
    sb.from('sales_appts').select('synced_at').order('synced_at', { ascending: false }).limit(1),
    all<Quote>((a, b) => sb.from('sales_quotes').select('*').in('employee_id', ids).gte('day', from).lte('day', to).range(a, b)),
    all<Quote>((a, b) => sb.from('sales_quotes').select('*').in('employee_id', ids).eq('is_open', true).range(a, b)),
  ]);
  const upcoming: Record<string, number> = {};
  for (const u of up) upcoming[u.employee_id] = (upcoming[u.employee_id] ?? 0) + 1;
  return { reps: (reps ?? []) as Rep[], ins, sold, sits, upcoming, quotes, openQuotes, syncedAt: synced.data?.[0]?.synced_at as string | undefined };
}

/** Every month back to the first synced one, for the all-time table. */
export async function loadAllTimeSold() {
  if (!supabase) throw new Error('The app is not connected to the server.');
  const sb = supabase;
  const { data: reps, error } = await sb.from('sales_reps').select('employee_id,name,team,sort').eq('active', true).order('sort');
  if (error) throw new Error(error.message);
  const ids = (reps ?? []).map(r => r.employee_id);
  const sold = await all<Sold>((a, b) => sb.from('sales_rep_sold').select('*').in('employee_id', ids).range(a, b));
  return { reps: (reps ?? []) as Rep[], months: soldByMonth((reps ?? []) as Rep[], sold) };
}

/** John 2026-12-29: on the month tabs, list reps by sold dollars, highest first (ties keep the usual order). */
export const SOLD_ORDER_PERIODS: PeriodKey[] = ['mtd', 'last_month'];
export function orderReps<T extends { soldValue: number; rep: { sort: number } }>(rows: T[], period: PeriodKey): T[] {
  if (!SOLD_ORDER_PERIODS.includes(period)) return rows;
  return [...rows].sort((a, b) => (b.soldValue - a.soldValue) || (a.rep.sort - b.rep.sort));
}
