// Owners tab (Nathan 2026-12-14): profit, cash and distributions for Nathan, Jonathan and Hunter only.
// The numbers are a read-only copy of QuickBooks (accrual) in owner_pnl / owner_balances, which the database
// only returns to logins listed in public.owners. Individual pay and the Mosquito Squad deal are left out on purpose.
import { supabase } from './supabase';

export type PnlRow = { month: string; section: string; account: string; kind: 'line' | 'total'; sort: number; amount: number };
export type BalanceRow = { month: string; metric: string; amount: number; as_of: string };
export type OwnerData = {
  pnl: PnlRow[]; balances: BalanceRow[];
  westonHeld: number; loadedAt: string | null; loadedThrough: string | null; loadNote: string | null;
};

const num = (v: unknown) => Number(v ?? 0) || 0;

export async function loadOwnerData(): Promise<OwnerData> {
  if (!supabase) throw new Error('Not connected');
  const [p, b, s] = await Promise.all([
    supabase.from('owner_pnl').select('month, section, account, kind, sort, amount').order('month').order('sort'),
    supabase.from('owner_balances').select('month, metric, amount, as_of').order('month'),
    supabase.from('owner_settings').select('key, value'),
  ]);
  const err = p.error ?? b.error ?? s.error;
  if (err) throw new Error(err.message);
  const set = new Map((s.data ?? []).map(r => [r.key as string, r.value as Record<string, unknown>]));
  const loaded = set.get('loaded') ?? {};
  return {
    pnl: (p.data ?? []).map(r => ({ ...r, amount: num(r.amount) })) as PnlRow[],
    balances: (b.data ?? []).map(r => ({ ...r, amount: num(r.amount) })) as BalanceRow[],
    westonHeld: num(set.get('weston_held')?.amount),
    loadedAt: (loaded.at as string) ?? null, loadedThrough: (loaded.through as string) ?? null, loadNote: (loaded.note as string) ?? null,
  };
}

export async function saveWestonHeld(amount: number): Promise<void> {
  if (!supabase) throw new Error('Not connected');
  const { error } = await supabase.from('owner_settings')
    .update({ value: { amount, note: 'Weston settlement cash held in TowneBank, kept out of operating cash' }, updated_at: new Date().toISOString() })
    .eq('key', 'weston_held');
  if (error) throw new Error(error.message);
}

export type OwnerPeriod = 'month' | 'last' | 'qtd' | 'ytd';
export const OWNER_PERIODS: { key: OwnerPeriod; label: string }[] = [
  { key: 'last', label: 'Last full month' }, { key: 'month', label: 'This month so far' },
  { key: 'qtd', label: 'Last 3 full months' }, { key: 'ytd', label: 'Year to date' },
];

/** The months (first-of-month dates) a period covers, given the months that have data. */
export function periodMonths(period: OwnerPeriod, months: string[], today: string): string[] {
  const cur = today.slice(0, 7) + '-01';
  const full = months.filter(m => m < cur);
  if (period === 'month') return months.filter(m => m === cur);
  if (period === 'last') return full.slice(-1);
  if (period === 'qtd') return full.slice(-3);
  return months.filter(m => m.slice(0, 4) === today.slice(0, 4));
}

export type PnlLine = { section: string; account: string; kind: 'line' | 'total'; amount: number; pctOfRevenue: number | null };

/** One P&L for the chosen months: each account summed, in QuickBooks order, with % of revenue. */
export function pnlFor(rows: PnlRow[], months: string[]): PnlLine[] {
  const pick = new Set(months);
  const by = new Map<string, PnlLine & { sort: number }>();
  for (const r of rows) {
    if (!pick.has(r.month)) continue;
    const k = `${r.section}|${r.account}`;
    const cur = by.get(k) ?? { section: r.section, account: r.account, kind: r.kind, amount: 0, pctOfRevenue: null, sort: r.sort };
    cur.amount += r.amount;
    by.set(k, cur);
  }
  const lines = [...by.values()].sort((a, b) => a.sort - b.sort);
  const rev = lines.find(l => l.account === 'Total income')?.amount ?? 0;
  return lines
    .filter(l => l.kind === 'total' || Math.abs(l.amount) >= 0.5)
    .map(l => ({ section: l.section, account: l.account, kind: l.kind, amount: round2(l.amount), pctOfRevenue: rev ? Math.round((l.amount / rev) * 1000) / 10 : null }));
}

const round2 = (v: number) => Math.round(v * 100) / 100;
const total = (rows: PnlRow[], month: string, account: string) => rows.find(r => r.month === month && r.account === account)?.amount ?? 0;

export type MonthSummary = {
  month: string; revenue: number; grossProfit: number; grossPct: number | null; overhead: number;
  operating: number; operatingPct: number | null; netIncome: number; partial: boolean;
};

/** One row per month: revenue, gross profit, overhead, operating profit (margin after overhead) and net income. */
export function monthSummaries(rows: PnlRow[], today: string): MonthSummary[] {
  const months = [...new Set(rows.map(r => r.month))].sort();
  const cur = today.slice(0, 7) + '-01';
  return months.map(m => {
    const revenue = total(rows, m, 'Total income');
    const grossProfit = total(rows, m, 'Gross profit');
    const operating = total(rows, m, 'Operating profit');
    const pct = (v: number) => (revenue ? Math.round((v / revenue) * 1000) / 10 : null);
    return {
      month: m, revenue, grossProfit, grossPct: pct(grossProfit), overhead: total(rows, m, 'Total overhead'),
      operating, operatingPct: pct(operating), netIncome: total(rows, m, 'Net income'), partial: m >= cur,
    };
  });
}

export type CashMonth = {
  month: string; asOf: string; bank: number; operating: number; change: number | null;
  ar: number; creditCard: number; debt: number; suspense: number;
};

/** Month-end cash: QuickBooks bank balance, minus the Weston money held apart = operating cash; plus AR and what is owed. */
export function cashTrend(bal: BalanceRow[], westonHeld: number): CashMonth[] {
  const months = [...new Set(bal.map(b => b.month))].sort();
  const get = (m: string, k: string) => bal.find(b => b.month === m && b.metric === k)?.amount ?? 0;
  // The Weston settlement checks were deposited 10/9/2026, so the held money only comes out of month-ends from October on.
  const heldFrom = '2026-10-01';
  let prev: number | null = null;
  return months.map(m => {
    const bank = get(m, 'bank');
    const operating = bank - (m >= heldFrom ? westonHeld : 0);
    const row: CashMonth = {
      month: m, asOf: bal.find(b => b.month === m && b.metric === 'bank')?.as_of ?? m, bank, operating,
      change: prev == null ? null : round2(operating - prev), ar: get(m, 'ar'), creditCard: get(m, 'credit_card'),
      debt: get(m, 'vehicle_loans') + get(m, 'notes_payable') + get(m, 'owner_loans'), suspense: get(m, 'cash_suspense'),
    };
    prev = operating;
    return row;
  });
}

export type Distribution = { partner: string; ytd: number; byMonth: { month: string; amount: number }[] };

/** Distributions this year by partner, from the year-to-date balances (the change each month is what was paid). */
export function distributions(bal: BalanceRow[], year: string): Distribution[] {
  const rows = bal.filter(b => b.metric.startsWith('distributions_ytd:') && b.month.startsWith(year));
  const partners = [...new Set(rows.map(r => r.metric.slice('distributions_ytd:'.length)))];
  return partners.map(partner => {
    const mine = rows.filter(r => r.metric === `distributions_ytd:${partner}`).sort((a, b) => a.month.localeCompare(b.month));
    let prev = 0;
    const byMonth = mine.map(r => { const amount = round2(r.amount - prev); prev = r.amount; return { month: r.month, amount }; })
      .filter(x => Math.abs(x.amount) >= 0.5);
    return { partner, ytd: mine[mine.length - 1]?.amount ?? 0, byMonth };
  }).sort((a, b) => b.ytd - a.ytd);
}
