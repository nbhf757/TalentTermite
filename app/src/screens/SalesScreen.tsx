import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  NOT_CONNECTED, PERIODS, isOpen, loadAllTimeSold, loadScorecard, periodRange, scoreReps, teamRow,
  type PeriodKey, type RepScore,
  orderReps,
} from '../lib/sales';
import { todayET } from '../lib/board';

const $ = (v: number | null) => (v == null ? '–' : v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }));
const pct = (v: number | null) => (v == null ? '–' : `${v}%`);
const days = (v: number | null) => (v == null ? '–' : `${Math.round(v)}`);
const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', timeZone: 'UTC' });
const monthLabel = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const TEAM: Record<string, string> = { homeowner: 'Homeowner sales', foundation: 'Foundation', wdi: 'WDI inspectors' };

/** Sales rep scorecard (Nathan 2026-12-13): one row per rep for John's weekly coaching. Read-only copy of FieldRoutes. */
/** Open proposals sit here too for office, managers and admins (Nathan 2026-12-14); reps keep their own Open tab. */
/** Tech leads (pest techs' "I saw something", Nathan 2026-12-15) sit next to open proposals. */
/** Leads by source (cost per lead / per sale by marketing source, Nathan 2026-12-15) for admins and managers. */
/** New leads (homeowner leads nobody has booked yet, Nathan 2026-12-26) for office, managers and admins. */
type SalesTab = 'period' | 'all' | 'open' | 'tech' | 'leads' | 'new';
export default function SalesScreen({ onClose, openList, techLeads, leads, newLeads }: { onClose: () => void; openList?: ReactNode; techLeads?: ReactNode; leads?: ReactNode; newLeads?: ReactNode }) {
  const [tab, setTabRaw] = useState<SalesTab>(() => (sessionStorage.getItem('talent_sales_tab') as SalesTab | null) ?? 'period');
  const setTab = (t: SalesTab) => { setTabRaw(t); sessionStorage.setItem('talent_sales_tab', t); };
  if (tab === 'tech' && techLeads) return (
    <>
      <div className="screen" style={{ paddingBottom: 0 }}>
        <div className="row-between">
          <h2>Sales</h2>
          <button onClick={onClose}>Back</button>
        </div>
        <SalesChips tab={tab} setTab={setTab} hasOpen={!!openList} hasTech hasLeads={!!leads} hasNew={!!newLeads} />
      </div>
      {techLeads}
    </>
  );
  if (tab === 'open' && openList) return (
    <>
      <div className="screen" style={{ paddingBottom: 0 }}>
        <div className="row-between">
          <h2>Sales</h2>
          <button onClick={onClose}>Back</button>
        </div>
        <SalesChips tab={tab} setTab={setTab} hasOpen hasTech={!!techLeads} hasLeads={!!leads} hasNew={!!newLeads} />
      </div>
      {openList}
    </>
  );
  if (tab === 'new' && newLeads) return (
    <div className="screen">
      <div className="row-between">
        <h2>Sales</h2>
        <button onClick={onClose}>Back</button>
      </div>
      <SalesChips tab={tab} setTab={setTab} hasOpen={!!openList} hasTech={!!techLeads} hasLeads={!!leads} hasNew />
      {newLeads}
    </div>
  );
  if (tab === 'leads' && leads) return (
    <div className="screen">
      <div className="row-between">
        <h2>Sales</h2>
        <button onClick={onClose}>Back</button>
      </div>
      <SalesChips tab={tab} setTab={setTab} hasOpen={!!openList} hasTech={!!techLeads} hasLeads hasNew={!!newLeads} />
      {leads}
    </div>
  );
  return (
    <div className="screen">
      <div className="row-between">
        <h2>Sales</h2>
        <button onClick={onClose}>Back</button>
      </div>
      <SalesChips tab={tab} setTab={setTab} hasOpen={!!openList} hasTech={!!techLeads} hasLeads={!!leads} hasNew={!!newLeads} />
      {tab === 'period' ? <Scorecard /> : <AllTime />}
      <section className="card">
        <strong>Not on this page yet</strong>
        <ul className="small muted" style={{ margin: '4px 0 0', paddingLeft: 18 }}>
          {NOT_CONNECTED.map(n => <li key={n.col}><strong>{n.col}:</strong> {n.why}</li>)}
        </ul>
      </section>
    </div>
  );
}

function SalesChips({ tab, setTab, hasOpen, hasTech = false, hasLeads = false, hasNew = false }: { tab: string; setTab: (t: SalesTab) => void; hasOpen: boolean; hasTech?: boolean; hasLeads?: boolean; hasNew?: boolean }) {
  return (
    <div className="chips">
      <button className={tab === 'period' ? 'primary' : ''} onClick={() => setTab('period')}>Scorecard</button>
      <button className={tab === 'all' ? 'primary' : ''} onClick={() => setTab('all')}>Sold by month</button>
      {hasNew && <button className={tab === 'new' ? 'primary' : ''} onClick={() => setTab('new')}>New leads</button>}
      {hasOpen && <button className={tab === 'open' ? 'primary' : ''} onClick={() => setTab('open')}>Open proposals</button>}
      {hasTech && <button className={tab === 'tech' ? 'primary' : ''} onClick={() => setTab('tech')}>Tech leads</button>}
      {hasLeads && <button className={tab === 'leads' ? 'primary' : ''} onClick={() => setTab('leads')}>Leads by source</button>}
    </div>
  );
}

function Scorecard() {
  const today = todayET();
  const [period, setPeriod] = useState<PeriodKey>('mtd');
  const range = useMemo(() => periodRange(period, today), [period, today]);
  const [data, setData] = useState<Awaited<ReturnType<typeof loadScorecard>> | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { setData(null); loadScorecard(range.from, range.to, today).then(setData).catch(e => setErr((e as Error).message)); }, [range, today]);

  const rows = useMemo(() => (data ? scoreReps(data.reps, data.ins, data.sold, data.sits, data.upcoming, today, data.quotes, data.openQuotes) : []), [data, today]);
  if (err) return <p className="warn small">{err}</p>;
  if (!data) return <p className="muted">Loading…</p>;
  const groups = ['homeowner', 'foundation', 'wdi'].map(t => ({ team: t, rows: orderReps(rows.filter(r => r.rep.team === t), period) })).filter(g => g.rows.length);
  return (
    <>
      <div className="chips">
        {PERIODS.map(p => <button key={p.key} className={period === p.key ? 'primary' : ''} onClick={() => setPeriod(p.key)}>{p.label}</button>)}
      </div>
      <p className="small muted">{shortDay(range.from)} to {shortDay(range.to)}. From FieldRoutes, updated {data.syncedAt ? new Date(data.syncedAt).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never'}. Tap a rep for their list. SmarterLaunch and ArcSite proposals go back to Nov 2025 and refresh nightly.</p>
      <div className="table-wrap">
        <table className="score">
          <thead>
            <tr>
              <th>Rep</th><th title="Appointments run on the rep's route: inspections, annual inspections, sit-downs and WDIs">Appts</th><th title="Homes sent a proposal in the period (app, SmarterLaunch, ArcSite). Several options for one home count once.">Quoted</th><th title="Adds up every option sent, so a home with three options counts all three">Quoted $</th><th title="Proposals still open today, any date">Open $</th><th title="Completed inspection visits on the rep's route (repeat visit within 90 days counts once)">Inspections</th>
              <th title="Proposal sit-down visits">Sit-downs</th><th title="Completed WDI (TMR) inspections on the rep's route">WDIs</th>
              <th title="Completed annual inspections, Sentricon annuals included. They count in Appts, not in Won or Close rate.">Annuals</th>
              <th title="Inspected customers who signed anything within 90 days">Won</th>
              <th title="Won ÷ inspections. Recent inspections can still close, so the current month rises over time.">Close rate</th>
              <th title="Median days from inspection to signed">Days to win</th>
              <th title="FieldRoutes 'Sold by' this rep, by date added">Sold</th><th>Sold $</th><th>Avg sale</th>
              <th title="Sold, then cancelled before any work">Cancelled</th><th title="Inspections, annual inspections, sit-downs and WDIs booked from today on">Booked ahead</th>
            </tr>
          </thead>
          {groups.map(g => {
            const t = teamRow(g.rows, data.ins, today);
            return (
              <tbody key={g.team}>
                <tr className="group-row"><td colSpan={17}>{TEAM[g.team] ?? g.team}</td></tr>
                {g.rows.map(r => <Row key={r.rep.employee_id} r={r} onClick={() => setOpen(open === r.rep.employee_id ? null : r.rep.employee_id)} active={open === r.rep.employee_id} />)}
                {g.rows.length > 1 && <Row r={{ ...t, rep: { employee_id: g.team, name: 'Total', team: g.team, sort: 0 } }} total />}
              </tbody>
            );
          })}
        </table>
      </div>
      {open && rows.some(r => r.rep.employee_id === open) && <RepDetail r={rows.find(r => r.rep.employee_id === open)!} data={data} today={today} onClose={() => setOpen(null)} />}
      <p className="small muted">Quoted counts each home once; Quoted $ adds up every option sent. Appts adds up inspections, sit-downs, WDIs and annual inspections. Close rate uses the Inspections column only. Won and close rate follow the customer, whoever entered the sale; Sold follows FieldRoutes' Sold by. Most sales sign within a week of the inspection, so the current month's close rate still rises. Nothing here changes FieldRoutes.</p>
      <p className="small muted"><strong>Not full data:</strong> WDIs count by whose route the visit sat on in FieldRoutes; January to July most WDIs sat on William Silva's and Andrew Ames' routes, so the WDI team's counts are low for those months. Calls, texts and talk time aren't connected.</p>
    </>
  );
}

function Row({ r, onClick, active, total }: { r: RepScore; onClick?: () => void; active?: boolean; total?: boolean }) {
  return (
    <tr className={`${total ? 'total-row' : ''}${active ? ' active' : ''}`} onClick={onClick} style={onClick ? { cursor: 'pointer' } : undefined}>
      <td>{r.rep.name}{onClick && <span className="muted small"> {active ? '▾' : '▸'}</span>}</td><td>{r.appts}</td><td>{r.quotedCount}</td><td>{$(r.quotedValue)}</td><td>{$(r.openValue)}</td><td>{r.inspections}{r.foundation > 0 && <span className="muted small"> ({r.foundation} fdn)</span>}</td><td>{r.sitDowns}</td><td>{r.wdis}</td><td>{r.annuals}</td>
      <td>{r.won}</td><td>{pct(r.closeRate)}</td><td>{days(r.medianDays)}</td>
      <td>{r.soldCount}</td><td>{$(r.soldValue)}</td><td>{$(r.avgSale)}</td>
      <td className={r.cancelledCount ? 'warn-text' : ''}>{r.cancelledCount ? `${r.cancelledCount} (${$(r.cancelledValue)})` : '0'}</td><td>{r.upcoming}</td>
    </tr>
  );
}

function RepDetail({ r, data, today, onClose }: { r: RepScore; data: Awaited<ReturnType<typeof loadScorecard>>; today: string; onClose: () => void }) {
  const id = r.rep.employee_id;
  // John (Dec 15): "nothing happens when I tap a rep" - the list opened below the long table, off screen. Scroll to it.
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [id]);
  const notWon = data.ins.filter(i => i.employee_id === id && !i.won_sub);
  const sold = data.sold.filter(s => s.employee_id === id);
  return (
    <section className="card" ref={ref}>
      <div className="row-between"><strong>{r.rep.name}</strong><button className="small" onClick={onClose}>Close</button></div>
      <div className="two-col">
        <div>
          <div className="small"><strong>Sold ({sold.length})</strong></div>
          {sold.length === 0 && <div className="small muted">None in this period.</div>}
          {sold.slice(0, 60).map(s => (
            <div key={s.subscription_id} className="small">{shortDay(s.sold_on)} · {s.customer_name ?? 'Customer'}{s.city ? `, ${s.city}` : ''} · {s.service_type} · <strong>{$(Number(s.value))}</strong>
              {s.initial_status === 'Cancelled' && !s.last_completed && <span className="warn-text"> cancelled</span>}</div>
          ))}
        </div>
        <div>
          <div className="small"><strong>Inspected, not signed ({notWon.length})</strong></div>
          {notWon.length === 0 && <div className="small muted">None.</div>}
          {notWon.slice(0, 60).map(i => (
            <div key={i.appointment_id} className="small">{shortDay(i.day)} · {i.customer_name ?? 'Customer'}{i.city ? `, ${i.city}` : ''}
              {i.type_id === '75' ? ' · foundation' : i.type_id === '57' ? ' · 2nd opinion' : ''}
              {isOpen(i, today) ? <span className="muted"> · open</span> : <span className="muted"> · no sale in 90 days</span>}</div>
          ))}
        </div>
      </div>
    </section>
  );
}

function AllTime() {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadAllTimeSold>> | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { loadAllTimeSold().then(setData).catch(e => setErr((e as Error).message)); }, []);
  if (err) return <p className="warn small">{err}</p>;
  if (!data) return <p className="muted">Loading…</p>;
  return (
    <>
      <p className="small muted">Sold $ by month (FieldRoutes "Sold by", contract value, by date added).</p>
      <div className="table-wrap">
        <table className="score">
          <thead><tr><th>Month</th>{data.reps.map(r => <th key={r.employee_id}>{r.name.split(' ')[0]}</th>)}<th>Total</th></tr></thead>
          <tbody>
            {data.months.map(m => (
              <tr key={m.month}><td>{monthLabel(m.month)}</td>{data.reps.map(r => <td key={r.employee_id}>{m.byRep[r.employee_id] ? $(m.byRep[r.employee_id]) : '–'}</td>)}<td><strong>{$(m.total)}</strong></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
