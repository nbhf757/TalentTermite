import { useEffect, useMemo, useState } from 'react';
import {
  LEFT_OUT_LABEL, PERIODS, addHandCost, byMonth, loadHandCosts, loadJobs, loadMaterialRates, loadQboMaterials, markReviewed, marginOf, marginPct,
  materialsCheck, needsMaterials, periodMonths, rankJobs, saveMaterialRate, summarize,
  loadRepRates, saveRepRate, salesOf, sellersWithoutRate,
  type HandCost, type MarginJob, type MaterialRate, type PeriodKey, type QboMonth, type RepRate, type Summary,
  crewLogLow,
} from '../lib/jobMargin';
import { todayET } from '../lib/board';

const $ = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }));
const pct = (v: number | null | undefined) => (v == null ? '—' : `${v.toFixed(1)}%`);
const monthLabel = (m: string) => new Date(`${m}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayLabel = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', timeZone: 'UTC' }) : '');
const MAT_SRC: Record<string, string> = { hand: 'hand-added', crew: 'logged by the crew lead', app: 'app proposal', none_needed: 'no materials on this work', estimate: 'estimated' };

/** Job margin (owner/admin only): share of revenue by period for counted jobs, what was left out and why,
 *  best and worst jobs, and a review list for hand-added costs. Read-only toward FieldRoutes. */
export default function MarginScreen({ onClose, userId }: { onClose: () => void; userId: string }) {
  const [tab, setTab] = useState<'periods' | 'jobs' | 'review'>('periods');
  const [jobs, setJobs] = useState<MarginJob[] | null>(null);
  const [costs, setCosts] = useState<HandCost[]>([]);
  const [rates, setRates] = useState<MaterialRate[]>([]);
  const [qbo, setQbo] = useState<QboMonth[]>([]);
  const [reps, setReps] = useState<RepRate[]>([]);
  const [err, setErr] = useState('');
  const reload = () => Promise.all([loadJobs(), loadHandCosts(), loadMaterialRates(), loadQboMaterials(), loadRepRates()])
    .then(([j, c, r, q, rr]) => { setJobs(j); setCosts(c); setRates(r); setQbo(q); setReps(rr); }).catch(e => setErr((e as Error).message));
  useEffect(() => { reload(); }, []);
  const unreviewed = costs.filter(c => !c.reviewed_at).length;
  return (
    <div className="screen margin">
      <div className="row-between">
        <h2>Job margin</h2>
        <button onClick={onClose}>Back</button>
      </div>
      <div className="chips">
        <button className={tab === 'periods' ? 'primary' : ''} onClick={() => setTab('periods')}>By period</button>
        <button className={tab === 'jobs' ? 'primary' : ''} onClick={() => setTab('jobs')}>Best and worst jobs</button>
        <button className={tab === 'review' ? 'primary' : ''} onClick={() => setTab('review')}>Review{unreviewed ? ` (${unreviewed})` : ''}</button>
      </div>
      {err ? <p className="warn small">{err}</p> : !jobs ? <p className="muted">Loading…</p>
        : tab === 'periods' ? <Periods jobs={jobs} qbo={qbo} />
        : tab === 'jobs' ? <Ranked jobs={jobs} />
        : <Review jobs={jobs} costs={costs} rates={rates} reps={reps} userId={userId} onChange={reload} />}
    </div>
  );
}

function ShareRow({ label, amount, share, strong }: { label: string; amount: number; share: number | null; strong?: boolean }) {
  return (
    <tr className={strong ? 'strong' : ''}>
      <td>{label}</td><td className="num">{$(amount)}</td><td className="num">{pct(share)}</td>
      <td className="bar-cell"><span className="bar" style={{ width: `${Math.max(0, Math.min(100, share ?? 0))}%` }} /></td>
    </tr>
  );
}

function SummaryCard({ s }: { s: Summary }) {
  return (
    <>
      <section className="card">
        <h3>{s.jobs} job{s.jobs === 1 ? '' : 's'} counted · {$(s.revenue)} revenue</h3>
        {s.jobs === 0 ? <p className="small muted">No job in this period has both crew time and materials yet. See what was left out below.</p> : (
          <table className="margin-table">
            <tbody>
              <ShareRow label="Gross margin" amount={s.margin} share={s.pct.margin} strong />
              <ShareRow label={s.estimated.jobs ? 'Materials (mostly estimated)' : 'Materials'} amount={s.materials} share={s.pct.materials} />
              <ShareRow label="Labor (crew + truck)" amount={s.labor} share={s.pct.labor} />
              <ShareRow label="Sales (commission + rep pay)" amount={s.sales} share={s.pct.sales} />
              <ShareRow label="Other (electrician, dumpster…)" amount={s.other} share={s.pct.other} />
            </tbody>
          </table>
        )}
        {s.jobs > 0 && <div className="small">Average job {$(s.avgJob)} · average margin {$(s.avgMargin)}</div>}
        {s.jobs > 0 && (
          <p className="small muted">
            Sales: {$(s.commission)} commission and {$(s.sales - s.commission)} rep salary and bonus, from what each rep was paid in 2026 per $ sold, plus payroll tax.
            {s.noRate.jobs > 0 ? ` ${s.noRate.jobs} job${s.noRate.jobs === 1 ? '' : 's'} (${$(s.noRate.revenue)}) were sold by someone with no rate set, so no sales cost: see the Review tab.` : ''}
          </p>
        )}
        {s.estimated.jobs > 0 && (
          <p className="small warn-text">
            Estimated: {s.estimated.jobs} of {s.jobs} jobs ({$(s.estimated.materials)} of {$(s.materials)} materials) use a % of revenue by type of work,
            not real receipts. Real costs added on the Review tab replace the estimate.
          </p>
        )}
      </section>
      <section className="card">
        <h3>Left out: {s.leftOutJobs} job{s.leftOutJobs === 1 ? '' : 's'}</h3>
        <table className="margin-table">
          <tbody>
            {s.leftOut.filter(r => r.jobs > 0).map(r => (
              <tr key={r.reason}>
                <td>{LEFT_OUT_LABEL[r.reason]}</td><td className="num">{r.jobs}</td>
                <td className="num">{r.reason === 'no_charge' ? <>{$(r.labor)} labor</> : <>{$(r.revenue)}</>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="small">
          Labor-only margin (revenue minus crew labor, every billed job with GPS time, materials not taken off): <strong>{pct(s.laborOnly.pct)}</strong> on {s.laborOnly.jobs} jobs, {$(s.laborOnly.revenue)}.
        </div>
      </section>
    </>
  );
}

function Periods({ jobs, qbo }: { jobs: MarginJob[]; qbo: QboMonth[] }) {
  const today = todayET();
  const [p, setP] = useState<PeriodKey>('last');
  const months = useMemo(() => periodMonths(p, today), [p, today]);
  const s = useMemo(() => summarize(jobs, months), [jobs, months]);
  const rows = useMemo(() => byMonth(jobs), [jobs]);
  const check = useMemo(() => materialsCheck(jobs, qbo), [jobs, qbo]);
  return (
    <>
      <div className="chips">
        {PERIODS.map(x => <button key={x.key} className={`chip${p === x.key ? ' on' : ''}`} onClick={() => setP(x.key)}>{x.label}</button>)}
      </div>
      <SummaryCard s={s} />
      <section className="card">
        <h3>By month</h3>
        <table className="margin-table">
          <thead><tr><th>Month</th><th className="num">Counted</th><th className="num">Margin</th><th className="num">Labor</th><th className="num">Materials</th><th className="num">Sales</th><th className="num">Left out</th><th className="num">Labor-only margin</th></tr></thead>
          <tbody>
            {rows.map(({ month, s: m }) => (
              <tr key={month}>
                <td>{monthLabel(month)}</td><td className="num">{m.jobs}</td><td className="num">{pct(m.pct.margin)}</td><td className="num">{pct(m.pct.labor)}</td>
                <td className="num">{pct(m.pct.materials)}</td><td className="num">{pct(m.pct.sales)}</td><td className="num">{m.leftOutJobs}</td><td className="num">{pct(m.laborOnly.pct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="small muted">
          A job lands in the month its work finished. Revenue is the FieldRoutes invoice before tax. Labor is GPS on-site time × crew size × loaded rate
          (pay incl. bonus, payroll tax, workers' comp, health) plus truck cost. GPS starts mid-June 2026, so June is mostly left out.
        </p>
      </section>
      {check.length > 0 && (
        <section className="card">
          <h3>Materials check against QuickBooks</h3>
          <table className="margin-table">
            <thead><tr><th>Month</th><th className="num">Crew jobs here</th><th className="num">QuickBooks Supplies and Materials</th><th className="num">Share</th></tr></thead>
            <tbody>
              {check.map(r => (
                <tr key={r.month}><td>{monthLabel(r.month)}</td><td className="num">{$(r.total)}</td><td className="num">{$(r.qbo)}</td><td className="num">{pct(r.share)}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="small muted">
            QuickBooks is the whole company (pest and termite chemicals too, plus crew jobs GPS missed) and books materials when bought, not when used,
            so single months swing. Over Aug–Nov the crew-job estimate should land near 75–80% of QuickBooks. If it drifts, change the % on the Review tab.
          </p>
        </section>
      )}
    </>
  );
}

/** Under 1 person-hour per $1,000 of work is rare for crew jobs: usually missing GPS, not a great job. */
const littleGps = (j: MarginJob) => j.revenue >= 1000 && (j.person_hours ?? 0) < j.revenue / 1000;

function JobLine({ j, score }: { j: MarginJob; score: number }) {
  return (
    <tr>
      <td>
        <strong>{j.customer_name || j.address || j.customer_id}</strong>
        <div className="small muted">{[j.address, j.city].filter(Boolean).join(', ')} · {dayLabel(j.first_day)}–{dayLabel(j.last_day)} · {j.crews ?? j.lead ?? ''}</div>
        <div className="small muted">{j.job_type}{j.work ? `: ${j.work}` : ''}</div>
        {j.material_cost != null && (
          <div className={`small${j.materials_source === 'estimate' ? ' warn-text' : ' muted'}`}>
            Materials {$(j.material_cost)}
            {j.materials_source === 'estimate' ? ` estimated (${j.material_pct ?? '?'}% for ${(j.material_family_label ?? 'this work').toLowerCase()})` : ` (${MAT_SRC[j.materials_source ?? ''] ?? 'known'})`}
          </div>
        )}
        {j.revenue > 0 && (
          <div className="small muted">
            {j.sales_source === 'rate' ? `Sold by ${j.rep_name}: sales cost ${$(salesOf(j))}`
              : j.sold_by ? `Sold by ${j.rep_name ?? `FieldRoutes employee ${j.sold_by}`}: no rate set, no sales cost` : 'No seller in FieldRoutes: no sales cost'}
          </div>
        )}
        {j.materials_source === 'crew' && ((j.crew_uncosted_items ?? 0) > 0 || crewLogLow(j)) && (
          <div className="small warn-text">
            {(j.crew_uncosted_items ?? 0) > 0 ? `${j.crew_uncosted_items} crew-logged item${j.crew_uncosted_items === 1 ? '' : 's'} not in the materials list (no price yet). ` : ''}
            {crewLogLow(j) ? `Crew log is under half the usual ${j.material_pct}% for this work (${j.crew_logged_visits ?? 0} visit${j.crew_logged_visits === 1 ? '' : 's'} logged). Check it.` : ''}
          </div>)}
        {littleGps(j) && <div className="small warn-text">Little GPS time for the job size: crew may have ridden in a truck without GPS, or the visit wasn't matched. Check before trusting this one.</div>}
      </td>
      <td className="num">{$(j.revenue)}</td>
      <td className="num">{j.person_hours != null ? `${Math.round(j.person_hours)} h` : '—'}</td>
      <td className={`num${score < 0.3 ? ' warn-text' : ''}`}>{pct(Math.round(score * 1000) / 10)}</td>
    </tr>
  );
}

function Ranked({ jobs }: { jobs: MarginJob[] }) {
  const today = todayET();
  const [p, setP] = useState<PeriodKey>('3m');
  const months = useMemo(() => periodMonths(p, today), [p, today]);
  // Jobs with almost no GPS time for their size are usually a missed truck, not a great job: keep them out of the ranking.
  const [showThin, setShowThin] = useState(false);
  const thin = useMemo(() => jobs.filter(j => j.month && months.includes(j.month) && littleGps(j)).length, [jobs, months]);
  const pool = useMemo(() => (showThin ? jobs : jobs.filter(j => !littleGps(j))), [jobs, showThin]);
  const full = rankJobs(pool, months, 'full');
  const [basis, setBasis] = useState<'full' | 'labor'>(full.pool >= 5 ? 'full' : 'labor');
  const r = basis === 'full' ? full : rankJobs(pool, months, 'labor');
  return (
    <>
      <div className="chips">
        {PERIODS.map(x => <button key={x.key} className={`chip${p === x.key ? ' on' : ''}`} onClick={() => setP(x.key)}>{x.label}</button>)}
      </div>
      <div className="chips">
        <button className={`chip${basis === 'full' ? ' on' : ''}`} onClick={() => setBasis('full')}>Full margin ({full.pool} jobs)</button>
        <button className={`chip${basis === 'labor' ? ' on' : ''}`} onClick={() => setBasis('labor')}>Labor-only margin</button>
      </div>
      {thin > 0 && (
        <p className="small muted">
          {showThin ? 'Including' : 'Leaving out'} {thin} job{thin === 1 ? '' : 's'} with little GPS time for their size (crew likely in a truck without GPS).{' '}
          <button className="link" onClick={() => setShowThin(!showThin)}>{showThin ? 'Leave them out' : 'Show them'}</button>
        </p>
      )}
      {basis === 'labor' && <p className="small warn-text">Labor-only: revenue minus crew labor. Materials are NOT taken off, so these percentages run high. Use it to spot jobs that ate crew time.</p>}
      {(['best', 'worst'] as const).map(k => (
        <section key={k} className="card">
          <h3>{k === 'best' ? 'Best' : 'Worst'} {r[k].length} of {r.pool} jobs ($500+)</h3>
          {r[k].length === 0 ? <p className="small muted">No jobs yet.</p> : (
            <table className="margin-table">
              <thead><tr><th>Job</th><th className="num">Revenue</th><th className="num">Crew</th><th className="num">Margin</th></tr></thead>
              <tbody>{r[k].map(j => <JobLine key={j.job_key} j={j} score={r.score(j)} />)}</tbody>
            </table>
          )}
        </section>
      ))}
    </>
  );
}

function Review({ jobs, costs, rates, reps, userId, onChange }: { jobs: MarginJob[]; costs: HandCost[]; rates: MaterialRate[]; reps: RepRate[]; userId: string; onChange: () => void }) {
  const today = todayET();
  const months = useMemo(() => periodMonths('3m', today), [today]);
  const missing = useMemo(() => needsMaterials(jobs, months), [jobs, months]);
  const byKey = useMemo(() => new Map(jobs.map(j => [j.job_key, j])), [jobs]);
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState({ kind: 'materials' as 'materials' | 'other', amount: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const save = async (key: string) => {
    setBusy(true); setMsg('');
    try { await addHandCost(key, form.kind, Number(form.amount), form.note); setForm({ kind: 'materials', amount: '', note: '' }); setOpen(null); onChange(); }
    catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  const pending = costs.filter(c => !c.reviewed_at);
  return (
    <>
      <section className="card">
        <h3>Hand-added costs to review ({pending.length})</h3>
        {pending.length === 0 ? <p className="small muted">Nothing waiting.</p> : pending.map(c => {
          const j = byKey.get(c.job_key);
          return (
            <div key={c.id} className="row-between review-row">
              <div>
                <strong>{$(c.amount)} {c.kind}</strong> · {j?.customer_name || j?.address || c.job_key}
                <div className="small muted">{c.note || 'No note'} · added {new Date(c.added_at).toLocaleDateString('en-US')}{j ? ` · job ${$(j.revenue)}, margin now ${pct(marginPct(j))}` : ''}</div>
              </div>
              <button onClick={() => markReviewed(c.id, userId).then(onChange)}>Reviewed</button>
            </div>
          );
        })}
      </section>
      <section className="card">
        <h3>Jobs on estimated materials, last 3 months ({missing.length})</h3>
        <p className="small muted">Biggest first. Add the real materials cost (supplier invoice, Home Depot receipt) and it replaces the estimate. Use "other" for an electrician, dumpster or commission.</p>
        {msg && <p className="warn small">{msg}</p>}
        {missing.slice(0, 60).map(j => (
          <div key={j.job_key} className="review-row">
            <div className="row-between" style={{ cursor: 'pointer' }} onClick={() => setOpen(open === j.job_key ? null : j.job_key)}>
              <div>
                <strong>{j.customer_name || j.address || j.customer_id}</strong> · {$(j.revenue)}
                <div className="small muted">{dayLabel(j.first_day)}–{dayLabel(j.last_day)} · {j.crews ?? ''} · labor {$(j.labor_cost)}
                  {j.materials_source === 'estimate' ? ` · materials est. ${$(j.material_cost)}` : ''} · {j.work ?? j.job_type ?? ''}</div>
              </div>
              <span>{open === j.job_key ? '▲' : 'Add cost'}</span>
            </div>
            {open === j.job_key && (
              <div className="row-between review-form">
                <select value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value as 'materials' | 'other' })}>
                  <option value="materials">Materials</option><option value="other">Other</option>
                </select>
                <input inputMode="decimal" placeholder="$ amount" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} />
                <input placeholder="Note (invoice #, what it was)" value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} />
                <button className="primary" disabled={busy || !form.amount} onClick={() => save(j.job_key)}>Save</button>
              </div>
            )}
          </div>
        ))}
      </section>
      <Rates rates={rates} onChange={onChange} />
      <RepRates reps={reps} jobs={jobs} onChange={onChange} />
      <section className="card">
        <h3>How materials are known</h3>
        <p className="small">Best first: a hand-added cost here, an app proposal linked to the FieldRoutes job, work that uses no materials (removal, debris, discounts),
          and otherwise an estimate: revenue × the % for the job's main work below. FieldRoutes invoices don't carry reliable quantities or line prices,
          so past jobs can't be costed from them. Each job shows which: {Object.values(MAT_SRC).join(', ')}.</p>
        <p className="small muted">Margin: {$(jobs.filter(j => j.status === 'counted').reduce((a, j) => a + marginOf(j), 0))} across all counted jobs so far.</p>
      </section>
    </>
  );
}

/** Admin-editable materials % by type of work. A change re-costs every estimated job at once. */
function Rates({ rates, onChange }: { rates: MaterialRate[]; onChange: () => void }) {
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const save = async (r: MaterialRate) => {
    setMsg('');
    try { await saveMaterialRate(r.family, Number(edit[r.family])); setEdit(e => { const x = { ...e }; delete x[r.family]; return x; }); onChange(); }
    catch (e) { setMsg((e as Error).message); }
  };
  return (
    <section className="card">
      <h3>Estimated materials % by type of work</h3>
      <p className="small muted">A job is costed by its main work (a crawl job with a few Sentricon stations counts as encapsulation). Set Dec 14 2026 from
        Home Depot job history, supplier unit costs and QuickBooks Supplies and Materials, Aug–Nov 2026.</p>
      {msg && <p className="warn small">{msg}</p>}
      <table className="margin-table">
        <tbody>
          {rates.map(r => (
            <tr key={r.family}>
              <td>{r.label}</td>
              <td className="num">
                <input className="pct-input" inputMode="decimal" aria-label={`${r.label} %`} value={edit[r.family] ?? String(r.pct)}
                  onChange={e => setEdit({ ...edit, [r.family]: e.target.value })} />%
              </td>
              <td>{edit[r.family] != null && edit[r.family] !== String(r.pct) && <button onClick={() => save(r)}>Save</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Admin-editable sales cost per rep: commission % and base pay % of the job's revenue. Sellers on counted jobs with no
 *  row yet are listed so a rate can be added (crew leads, office, former reps). */
function RepRates({ reps, jobs, onChange }: { reps: RepRate[]; jobs: MarginJob[]; onChange: () => void }) {
  const missing = useMemo(() => sellersWithoutRate(jobs), [jobs]);
  const [edit, setEdit] = useState<Record<string, { c: string; b: string; name: string }>>({});
  const [msg, setMsg] = useState('');
  const row = (id: string, name: string, c: number, b: number) => edit[id] ?? { c: String(c), b: String(b), name };
  const save = async (id: string) => {
    const e = edit[id]; if (!e) return;
    setMsg('');
    try { await saveRepRate({ employee_id: id, name: e.name.trim() || id, commission_pct: Number(e.c), base_pct: Number(e.b) }); setEdit(x => { const y = { ...x }; delete y[id]; return y; }); onChange(); }
    catch (er) { setMsg((er as Error).message); }
  };
  const line = (id: string, name: string, c: number, b: number, note: string | null, isNew: boolean) => {
    const r = row(id, name, c, b);
    const set = (k: 'c' | 'b' | 'name', v: string) => setEdit({ ...edit, [id]: { ...r, [k]: v } });
    const changed = !!edit[id];
    return (
      <tr key={id}>
        <td>{isNew && !name ? <input aria-label={`Name for ${id}`} placeholder={`FieldRoutes employee ${id}`} value={r.name} onChange={e => set('name', e.target.value)} /> : name}
          {note && <div className="small muted">{note}</div>}</td>
        <td className="num"><input className="pct-input" inputMode="decimal" aria-label={`${name} commission %`} value={r.c} onChange={e => set('c', e.target.value)} />%</td>
        <td className="num"><input className="pct-input" inputMode="decimal" aria-label={`${name} base pay %`} value={r.b} onChange={e => set('b', e.target.value)} />%</td>
        <td>{changed && <button onClick={() => save(id)}>Save</button>}</td>
      </tr>
    );
  };
  return (
    <section className="card">
      <h3>Sales cost by rep</h3>
      <p className="small muted">The job's FieldRoutes seller × these % of the job's revenue, plus 7.65% payroll tax. Set Dec 15 2026 from 2026 payroll
        (commissions, and salary + bonus for the homeowner reps) divided by what each rep sold in FieldRoutes this year.</p>
      {msg && <p className="warn small">{msg}</p>}
      <table className="margin-table">
        <thead><tr><th>Rep</th><th className="num">Commission</th><th className="num">Base pay</th><th /></tr></thead>
        <tbody>
          {reps.map(r => line(r.employee_id, r.name, r.commission_pct, r.base_pct, r.note, false))}
          {missing.map(m => line(m.sold_by, m.name ?? '', 0, 0, `No rate yet: sold ${m.jobs} counted job${m.jobs === 1 ? '' : 's'}, ${$(m.revenue)}. Leave 0 if they earn no commission.`, true))}
        </tbody>
      </table>
    </section>
  );
}
