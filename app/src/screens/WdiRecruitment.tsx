import { useEffect, useMemo, useState } from 'react';
import { EXPECTED_RECRUITERS, loadRecruitment, pctOf, type Recruiter, type Recruitment } from '../lib/wdiGrowth';

const shortDay = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: '2-digit', timeZone: 'UTC' }) : '–');
const first = (n: string) => n.split(' ')[0];
const $ = (v: number) => Number(v || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

/** Agent recruitment lists (Nathan 2026-12-14): one list per recruiter, from their first-time "special" WDIs in FieldRoutes. */
export default function WdiRecruitment() {
  const [d, setD] = useState<Recruitment | null>(null);
  const [err, setErr] = useState('');
  const [who, setWho] = useState(EXPECTED_RECRUITERS[0]);
  useEffect(() => { loadRecruitment().then(setD).catch(e => setErr((e as Error).message)); }, []);
  const names = useMemo(() => {
    const have = (d?.recruiters ?? []).map(r => r.recruiter);
    return [...EXPECTED_RECRUITERS, ...have.filter(n => !EXPECTED_RECRUITERS.includes(n))];
  }, [d]);
  if (err) return <p className="warn small">{navigator.onLine ? err : "You're offline. The lists load when you have signal."}</p>;
  if (!d) return <p className="muted">Loading…</p>;
  const r = d.recruiters.find(x => x.recruiter === who);
  return (
    <>
      <div className="chips">
        {names.map(n => {
          const x = d.recruiters.find(y => y.recruiter === n);
          return <button key={n} className={who === n ? 'primary' : ''} onClick={() => setWho(n)}>{first(n)} ({x ? x.agents.length : 0})</button>;
        })}
      </div>
      {r ? <RecruiterList r={r} quotesSynced={d.quotes_synced_through} /> : (
        <section className="card">
          <h3>{who}</h3>
          <p className="small">{first(who)}'s first-time inspections aren't marked in FieldRoutes yet, so there's no list to show.
            Corry's and Artie's are booked as their own service type ("TMR- Corry Special", "TMR- Artie Special"). Once the office books {first(who)}'s
            as "TMR- {first(who)} Special", tell Claude the new type and his list fills in from then on.</p>
        </section>
      )}
      <p className="small muted">From FieldRoutes (read only). An agent is listed when one of their customers had a {r ? `"${r.recruiter.split(' ')[0]} Special"` : 'special'} WDI.
        Quoted = SmarterLaunch and ArcSite proposals (back to Nov 2025, refreshed nightly; ArcSite ones matched by street address when they have no FieldRoutes id) plus app proposals on the same customers in the same window. WDI revenue = work sold in FieldRoutes on those agents' WDI customers from 7 days before to 120 days after each WDI since the agent's first special (contract value), not counting the inspection fee or sales cancelled before any work. Agent tags are often added a few days late; inspections still waiting for a tag are listed at the bottom. Agent tags read {d.flags_checked_through ? new Date(d.flags_checked_through).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never'}.</p>
    </>
  );
}

function RecruiterList({ r, quotesSynced }: { r: Recruiter; quotesSynced: string | null }) {
  const back = r.agents.filter(a => a.before_12 > 0).length;
  const pc = (v: number | null) => (v == null ? '–' : `${v}%`);
  const sale = pctOf(r.sold_wdis, r.wdis); const quoteRate = pctOf(r.quoted_wdis, r.wdis); const won = pctOf(r.revenue, r.quoted);
  return (
    <>
      <div className="kpis">
        <div className="kpi"><div className="kpi-label">{first(r.recruiter)} Specials</div><div className="kpi-value">{r.specials}</div><div className="kpi-sub">completed WDIs, {r.wdis} from tagged agents since</div></div>
        <div className="kpi"><div className="kpi-label">Agents brought in</div><div className="kpi-value">{r.agents.length}</div><div className="kpi-sub">{r.agents.length - back} brand new, {back} had a WDI with us in the year before</div></div>
        <div className="kpi"><div className="kpi-label">Agents who came back</div><div className="kpi-value">{pc(pctOf(r.returned, r.agents.length))}</div><div className="kpi-sub">{r.returned} of {r.agents.length} sent a regular WDI after the special</div></div>
        <div className="kpi"><div className="kpi-label">Quoted</div><div className="kpi-value">{r.quoted > 0 ? $(r.quoted) : '–'}</div>
          <div className="kpi-sub">{r.quotes > 0 ? `${r.quotes} quote${r.quotes === 1 ? '' : 's'} on ${r.quoted_wdis} WDIs (${pc(quoteRate)})` : quotesSynced ? 'no quotes found on these WDIs yet' : 'waiting for the SmarterLaunch/ArcSite proposal sync'}</div></div>
        <div className="kpi"><div className="kpi-label">WDI revenue sold</div><div className="kpi-value">{$(r.revenue)}</div><div className="kpi-sub">{r.jobs} sale{r.jobs === 1 ? '' : 's'}, inspection fees left out{won != null ? ` · ${won}% of quoted $` : ''}</div></div>
        <div className="kpi"><div className="kpi-label">WDIs that turned into a sale</div><div className="kpi-value">{pc(sale)}</div><div className="kpi-sub">{r.sold_wdis} of {r.wdis} WDIs</div></div>
        <div className="kpi"><div className="kpi-label">Waiting for agent tag</div><div className="kpi-value">{r.untagged.length}</div><div className="kpi-sub">specials with no agent on the customer</div></div>
      </div>
      <section className="card">
        <h3>{r.recruiter}'s agents</h3>
        {!r.agents.length ? <p className="small muted">No tagged agents yet.</p> : (
          <div className="table-wrap">
            <table className="score">
              <thead><tr><th>Agent</th><th>Brokerage</th><th>First special</th><th>Specials</th><th title="Regular (not special) WDIs from this agent after their first special">Regular WDIs since</th><th title="SmarterLaunch, ArcSite and app proposals on this agent's WDI customers">Quoted</th><th title="Work sold on this agent's WDI customers (7 days before to 120 days after each WDI), inspection fee and cancelled sales left out">WDI revenue</th><th>Last WDI</th><th></th></tr></thead>
              <tbody>
                {r.agents.map(a => (
                  <tr key={a.flag_id}>
                    <td>{a.agent}</td><td className="small">{a.brokerage || ''}</td><td>{shortDay(a.first_special)}</td><td>{a.specials}</td>
                    <td>{a.regular_since ? <strong style={{ color: '#15803d' }}>{a.regular_since}</strong> : <span className="muted">0</span>}</td>
                    <td>{a.quoted > 0 ? $(a.quoted) : <span className="muted">–</span>}</td>
                    <td>{a.revenue > 0 ? <strong>{$(a.revenue)}</strong> : <span className="muted">–</span>}{a.jobs > 1 && <span className="small muted"> ({a.jobs})</span>}</td>
                    <td>{shortDay(a.last_wdi)}</td>
                    <td className="small muted">{a.before_12 ? 'used us in the prior year' : 'new'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {r.untagged.length > 0 && (
        <section className="card">
          <h3>Specials with no agent tag yet ({r.untagged.length})</h3>
          {r.untagged.map(u => <div key={u.customer_id + u.day} className="small">{shortDay(u.day)} · {u.address || u.name || `Customer ${u.customer_id}`}{u.city ? `, ${u.city}` : ''} · FR #{u.customer_id}</div>)}
        </section>
      )}
    </>
  );
}
