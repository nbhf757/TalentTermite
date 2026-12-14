import { useEffect, useMemo, useState } from 'react';
import { change, loadGrowth, monthPairs, ytd, type Growth, type GrowthAgent } from '../lib/wdiGrowth';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDay = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: '2-digit', timeZone: 'UTC' }) : '–');
const Pct = ({ v }: { v: number | null }) => (v == null ? <span className="muted">–</span>
  : <span style={{ color: v > 0 ? '#15803d' : v < 0 ? '#dc2626' : undefined, fontWeight: 600 }}>{v > 0 ? '+' : ''}{v}%</span>);

/** Real estate growth (Nathan 2026-12-14): WDIs and agents this year vs last year. Read-only copy of FieldRoutes. */
export default function WdiGrowth() {
  const [g, setG] = useState<Growth | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { loadGrowth().then(setG).catch(e => setErr((e as Error).message)); }, []);
  const pairs = useMemo(() => (g ? monthPairs(g) : []), [g]);
  if (err) return <p className="warn small">{navigator.onLine ? err : "You're offline. Growth numbers load when you have signal."}</p>;
  if (!g) return <p className="muted">Loading…</p>;

  const y = Number(g.today.slice(0, 4));
  const w = ytd(g, 'wdis'); const na = ytd(g, 'new_agents'); const sp = ytd(g, 'specials');
  const max = Math.max(1, ...pairs.map(p => Math.max(p.cur.wdis, p.ly.wdis)));
  const untaggedYtd = ytd(g, 'untagged').now;

  return (
    <>
      <div className="kpis">
        <div className="kpi">
          <div className="kpi-label">WDIs {y} to date</div>
          <div className="kpi-value">{w.now.toLocaleString()}</div>
          <div className="kpi-sub"><Pct v={w.pct} /> vs {w.before.toLocaleString()} same days {y - 1}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Agents sending WDIs (12 mo)</div>
          <div className="kpi-value">{g.agents_12}</div>
          <div className="kpi-sub"><Pct v={change(g.agents_12, g.agents_prior_12)} /> vs {g.agents_prior_12} the 12 months before</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">New agents {y} to date</div>
          <div className="kpi-value">{na.now}</div>
          <div className="kpi-sub"><Pct v={na.pct} /> vs {na.before} same days {y - 1}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Repeat agents (2+ WDIs)</div>
          <div className="kpi-value">{g.repeat_12}</div>
          <div className="kpi-sub"><Pct v={change(g.repeat_12, g.repeat_prior_12)} /> vs {g.repeat_prior_12} the 12 months before</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Corry/Artie Specials {y}</div>
          <div className="kpi-value">{sp.now}</div>
          <div className="kpi-sub">{w.now ? Math.round((sp.now / w.now) * 100) : 0}% of WDIs this year</div>
        </div>
      </div>

      <section className="card">
        <h3>WDIs by month, {y} vs {y - 1}</h3>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 150, padding: '8px 0 0' }} role="img" aria-label={`WDIs by month, ${y} vs ${y - 1}`}>
          {pairs.map((p, i) => (
            <div key={p.mm} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%' }}>
              <div style={{ flex: 1, width: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 2 }}>
                <div title={`${MON[i]} ${y - 1}: ${p.ly.wdis}`} style={{ width: '42%', height: `${(p.ly.wdis / max) * 100}%`, background: '#cbd5e1', borderRadius: '3px 3px 0 0' }} />
                <div title={`${MON[i]} ${y}: ${p.cur.wdis}${p.partial ? ' so far' : ''}`} style={{ width: '42%', height: `${(p.cur.wdis / max) * 100}%`, background: p.partial ? '#86b7e8' : '#1d6fb8', borderRadius: '3px 3px 0 0', opacity: p.started ? 1 : 0 }} />
              </div>
              <div className="small muted" style={{ fontSize: 11 }}>{MON[i]}</div>
            </div>
          ))}
        </div>
        <p className="small muted" style={{ margin: '6px 0 0' }}>
          <span style={{ display: 'inline-block', width: 10, height: 10, background: '#cbd5e1', marginRight: 4 }} />{y - 1}
          <span style={{ display: 'inline-block', width: 10, height: 10, background: '#1d6fb8', margin: '0 4px 0 12px' }} />{y} (light = month so far)
        </p>
        <div className="table-wrap">
          <table className="score">
            <thead>
              <tr><th>Month</th><th>WDIs</th><th>{y - 1}</th><th>Change</th><th title="Agents whose first WDI with us in 12 months fell in this month">New agents</th><th>{y - 1}</th>
                <th title="Different agents with a WDI this month">Agents</th><th title="TMR Corry and Artie Specials">Specials</th><th title="WDIs whose customer has no agent tag in FieldRoutes">No agent tag</th></tr>
            </thead>
            <tbody>
              {pairs.filter(p => p.started).map((p, i) => (
                <tr key={p.mm}>
                  <td>{MON[i]}{p.partial ? ' (so far)' : ''}</td><td><strong>{p.cur.wdis}</strong></td><td>{p.ly.wdis}</td>
                  <td>{p.partial ? <span className="muted">–</span> : <Pct v={change(p.cur.wdis, p.ly.wdis)} />}</td>
                  <td>{p.cur.new_agents}</td><td>{p.ly.new_agents}</td><td>{p.cur.agents}</td><td>{p.cur.specials || ''}</td><td>{p.cur.untagged || ''}</td>
                </tr>
              ))}
              <tr className="total-row"><td>Year to date</td><td>{w.now}</td><td>{w.before}</td><td><Pct v={w.pct} /></td><td>{na.now}</td><td>{na.before}</td><td>{g.agents_12 ? '' : ''}</td><td>{sp.now || ''}</td><td>{untaggedYtd || ''}</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <AgentTable title="Top agents, last 12 months" rows={g.top} empty="No tagged agents yet." />
      <AgentTable title="Gone quiet: 2+ WDIs the year before, none in the last 12 months" rows={g.lost} empty="Nobody. Every agent with 2+ WDIs the year before has sent one since." lost />

      <p className="small muted">
        From FieldRoutes (read only), completed WDI inspections, every TMR type except TMR Services. Agent = the customer's agent tag in FieldRoutes; tags are often added a few days after the inspection, so the last week can rise.{' '}
        {y - 1} figures for this month are pro-rated to today's date. Data from {shortDay(g.data_from)}; agent tags read {g.flags_checked_through ? new Date(g.flags_checked_through).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never'}.
      </p>
    </>
  );
}

function AgentTable({ title, rows, empty, lost }: { title: string; rows: GrowthAgent[]; empty: string; lost?: boolean }) {
  return (
    <section className="card">
      <h3>{title}</h3>
      {!rows.length ? <p className="small muted">{empty}</p> : (
        <div className="table-wrap">
          <table className="score">
            <thead><tr><th>Agent</th><th>Brokerage</th><th>Last 12 mo</th><th>12 mo before</th><th>Change</th><th>Last WDI</th></tr></thead>
            <tbody>
              {rows.map(a => (
                <tr key={a.flag_id}>
                  <td>{a.agent}</td><td className="small">{a.brokerage || ''}</td><td><strong>{a.last_12}</strong></td><td>{a.prior_12}</td>
                  <td>{lost ? <span className="warn-text">stopped</span> : a.prior_12 ? <Pct v={change(a.last_12, a.prior_12)} /> : <span style={{ color: '#15803d', fontWeight: 600 }}>new</span>}</td>
                  <td>{shortDay(a.last_wdi)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
