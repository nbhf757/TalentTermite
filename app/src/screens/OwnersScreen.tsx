import { useEffect, useMemo, useState } from 'react';
import {
  OWNER_PERIODS, cashTrend, distributions, loadOwnerData, monthSummaries, periodMonths, pnlFor, saveWestonHeld,
  type OwnerData, type OwnerPeriod,
} from '../lib/owners';
import { todayET } from '../lib/board';

const $ = (v: number | null | undefined) => (v == null ? '–' : v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }));
const pct = (v: number | null) => (v == null ? '–' : `${v}%`);
const monthLabel = (m: string) => new Date(`${m.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const SECTION: Record<string, string> = { Income: 'Revenue', COGS: 'Cost of jobs', Expenses: 'Overhead', OtherIncome: 'Other income', OtherExpenses: 'Other expenses' };

/** Owners tab (Nathan 2026-12-14): only Nathan, Jonathan and Hunter. Profit, cash and distributions from QuickBooks. */
export default function OwnersScreen({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'profit' | 'cash' | 'dist'>('profit');
  const [data, setData] = useState<OwnerData | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { loadOwnerData().then(setData).catch(e => setErr((e as Error).message)); }, []);
  return (
    <div className="screen margin">
      <div className="row-between">
        <h2>🔒 Owners</h2>
        <button onClick={onClose}>Back</button>
      </div>
      <p className="small muted">Only the owners can open this tab. John and the rest of the team can't see it or its numbers.</p>
      <div className="chips">
        <button className={tab === 'profit' ? 'primary' : ''} onClick={() => setTab('profit')}>Profit</button>
        <button className={tab === 'cash' ? 'primary' : ''} onClick={() => setTab('cash')}>Cash</button>
        <button className={tab === 'dist' ? 'primary' : ''} onClick={() => setTab('dist')}>Distributions</button>
      </div>
      {err ? <p className="warn small">{err}</p> : !data ? <p className="muted">Loading…</p>
        : tab === 'profit' ? <Profit d={data} /> : tab === 'cash' ? <Cash d={data} onHeld={h => setData({ ...data, westonHeld: h })} /> : <Dist d={data} />}
      {data && (
        <p className="small muted">
          From QuickBooks (accrual), read-only{data.loadedThrough ? `, through ${dayLabel(data.loadedThrough)}` : ''}
          {data.loadedAt ? `, copied ${new Date(data.loadedAt).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}.
          {data.loadNote ? ` ${data.loadNote}` : ''}
        </p>
      )}
    </div>
  );
}

function Profit({ d }: { d: OwnerData }) {
  const today = todayET();
  const [period, setPeriod] = useState<OwnerPeriod>('last');
  const months = useMemo(() => [...new Set(d.pnl.map(r => r.month))].sort(), [d]);
  const pick = useMemo(() => periodMonths(period, months, today), [period, months, today]);
  const lines = useMemo(() => pnlFor(d.pnl, pick), [d, pick]);
  const summary = useMemo(() => monthSummaries(d.pnl, today), [d, today]);
  const get = (a: string) => lines.find(l => l.account === a);
  const rev = get('Total income'); const gp = get('Gross profit'); const op = get('Operating profit'); const ni = get('Net income');
  let lastSection = '';
  return (
    <>
      <div className="chips">
        {OWNER_PERIODS.map(p => <button key={p.key} className={`chip${period === p.key ? ' on' : ''}`} onClick={() => setPeriod(p.key)}>{p.label}</button>)}
      </div>
      <p className="small muted">{pick.length ? `${monthLabel(pick[0])}${pick.length > 1 ? ` to ${monthLabel(pick[pick.length - 1])}` : ''}` : 'No months yet'}
        {pick.some(m => m >= today.slice(0, 7) + '-01') ? '. This month is not finished and the bookkeeper has not posted most of it yet.' : ''}</p>
      <div className="kpis">
        <div className="kpi"><div className="kpi-label">Revenue</div><div className="kpi-value">{$(rev?.amount)}</div></div>
        <div className="kpi"><div className="kpi-label">Gross profit</div><div className="kpi-value">{$(gp?.amount)}</div><div className="kpi-sub">{pct(gp?.pctOfRevenue ?? null)} of revenue</div></div>
        <div className={`kpi${(op?.pctOfRevenue ?? 0) < 10 ? ' amber' : ''}`}><div className="kpi-label">Operating profit (after overhead)</div><div className="kpi-value">{$(op?.amount)}</div><div className="kpi-sub">{pct(op?.pctOfRevenue ?? null)} margin</div></div>
        <div className={`kpi${(ni?.amount ?? 0) < 0 ? ' red' : ''}`}><div className="kpi-label">Net income</div><div className="kpi-value">{$(ni?.amount)}</div><div className="kpi-sub">after depreciation, settlement, other</div></div>
      </div>
      <section className="card">
        <h3>Profit and loss</h3>
        <table className="margin-table">
          <thead><tr><th>Account</th><th className="num">Amount</th><th className="num">% of revenue</th></tr></thead>
          <tbody>
            {lines.map(l => {
              const head = l.kind === 'line' && l.section !== lastSection ? SECTION[l.section] ?? l.section : null;
              if (l.kind === 'line') lastSection = l.section;
              return [
                head && <tr key={`h-${l.section}`} className="group-row"><td colSpan={3}>{head}</td></tr>,
                <tr key={`${l.section}-${l.account}`} className={l.kind === 'total' ? 'strong' : ''}>
                  <td>{l.account}</td><td className={`num${l.amount < 0 && l.kind === 'total' ? ' warn-text' : ''}`}>{$(l.amount)}</td><td className="num">{pct(l.pctOfRevenue)}</td>
                </tr>,
              ];
            })}
          </tbody>
        </table>
      </section>
      <section className="card">
        <h3>By month</h3>
        <div className="table-wrap">
          <table className="margin-table">
            <thead><tr><th>Month</th><th className="num">Revenue</th><th className="num">Gross margin</th><th className="num">Overhead</th><th className="num">Operating profit</th><th className="num">Margin after overhead</th><th className="num">Net income</th></tr></thead>
            <tbody>
              {[...summary].reverse().map(s => (
                <tr key={s.month}>
                  <td>{monthLabel(s.month)}{s.partial ? ' (so far)' : ''}</td><td className="num">{$(s.revenue)}</td><td className="num">{pct(s.grossPct)}</td>
                  <td className="num">{$(s.overhead)}</td><td className={`num${s.operating < 0 ? ' warn-text' : ''}`}>{$(s.operating)}</td>
                  <td className="num">{pct(s.operatingPct)}</td><td className={`num${s.netIncome < 0 ? ' warn-text' : ''}`}>{$(s.netIncome)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted">Margin after overhead = operating profit ÷ revenue, before depreciation, the Weston settlement and other one-time items.</p>
      </section>
    </>
  );
}

function Cash({ d, onHeld }: { d: OwnerData; onHeld: (v: number) => void }) {
  const trend = useMemo(() => cashTrend(d.balances, d.westonHeld), [d]);
  const now = trend[trend.length - 1];
  const [edit, setEdit] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  if (!now) return <p className="muted">No cash data yet.</p>;
  const save = () => {
    const v = Number((edit ?? '').replace(/[$,\s]/g, ''));
    if (!Number.isFinite(v) || v < 0) { setMsg('Enter a dollar amount.'); return; }
    saveWestonHeld(v).then(() => { onHeld(v); setEdit(null); setMsg(''); }).catch(e => setMsg((e as Error).message));
  };
  return (
    <>
      <div className="kpis">
        <div className="kpi"><div className="kpi-label">Operating cash</div><div className="kpi-value">{$(now.operating)}</div><div className="kpi-sub">as of {dayLabel(now.asOf)}</div></div>
        <div className="kpi"><div className="kpi-label">Weston settlement held</div><div className="kpi-value">{$(d.westonHeld)}</div><div className="kpi-sub">kept apart in TowneBank</div></div>
        <div className="kpi"><div className="kpi-label">Total in bank (QuickBooks)</div><div className="kpi-value">{$(now.bank)}</div><div className="kpi-sub">{now.suspense ? `incl. ${$(now.suspense)} not yet sorted` : 'TowneBank checking'}</div></div>
        <div className="kpi"><div className="kpi-label">Customers owe us (AR)</div><div className="kpi-value">{$(now.ar)}</div></div>
        <div className="kpi"><div className="kpi-label">We owe</div><div className="kpi-value">{$(now.debt + now.creditCard)}</div><div className="kpi-sub">loans and notes {$(now.debt)}, Chase card {$(now.creditCard)}</div></div>
      </div>
      <section className="card">
        <h3>Cash by month end</h3>
        <div className="table-wrap">
          <table className="margin-table">
            <thead><tr><th>Month</th><th className="num">In bank</th><th className="num">Operating cash</th><th className="num">Change</th><th className="num">AR</th><th className="num">Loans and notes</th></tr></thead>
            <tbody>
              {[...trend].reverse().map(c => (
                <tr key={c.month}>
                  <td>{c === now ? dayLabel(c.asOf) : monthLabel(c.month)}</td>
                  <td className="num">{$(c.bank)}</td><td className="num">{$(c.operating)}</td>
                  <td className={`num${(c.change ?? 0) < 0 ? ' warn-text' : ''}`}>{c.change == null ? '–' : `${c.change > 0 ? '+' : ''}${$(c.change)}`}</td>
                  <td className="num">{$(c.ar)}</td><td className="num">{$(c.debt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted">Operating cash = the QuickBooks bank balance minus the Weston settlement money held apart (from October 2026, when it was deposited).
          The October jump in loans and notes is the ~$470K Weston seller note forgiven in the settlement.</p>
        {edit == null
          ? <button className="small" onClick={() => setEdit(String(d.westonHeld))}>Change the held Weston amount</button>
          : <div className="row-between">
              <input inputMode="decimal" value={edit} onChange={e => setEdit(e.target.value)} aria-label="Weston settlement held" />
              <button className="primary" onClick={save}>Save</button><button onClick={() => { setEdit(null); setMsg(''); }}>Cancel</button>
            </div>}
        {msg && <p className="warn small">{msg}</p>}
      </section>
    </>
  );
}

function Dist({ d }: { d: OwnerData }) {
  const year = todayET().slice(0, 4);
  const rows = useMemo(() => distributions(d.balances, year), [d, year]);
  const months = [...new Set(rows.flatMap(r => r.byMonth.map(x => x.month)))].sort();
  const all = rows.reduce((a, r) => a + r.ytd, 0);
  return (
    <section className="card">
      <h3>Distributions in {year}</h3>
      <div className="table-wrap">
        <table className="margin-table">
          <thead><tr><th>Partner</th>{months.map(m => <th key={m} className="num">{monthLabel(m)}</th>)}<th className="num">Year to date</th></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.partner}>
                <td>{r.partner}</td>
                {months.map(m => <td key={m} className="num">{$(r.byMonth.find(x => x.month === m)?.amount ?? null)}</td>)}
                <td className="num">{$(r.ytd)}</td>
              </tr>
            ))}
            <tr className="strong"><td>Total</td>{months.map(m => <td key={m} className="num">{$(rows.reduce((a, r) => a + (r.byMonth.find(x => x.month === m)?.amount ?? 0), 0))}</td>)}<td className="num">{$(all)}</td></tr>
          </tbody>
        </table>
      </div>
      <p className="small muted">From the Partner&apos;s Distribution accounts in QuickBooks. Shown in the month QuickBooks dated them.</p>
    </section>
  );
}
