import { useEffect, useMemo, useState } from 'react';
import {
  LEFT_OUT_LABEL, PERIODS, addHandCost, byMonth, loadHandCosts, loadJobs, markReviewed, marginOf, marginPct, needsMaterials, periodMonths, rankJobs, summarize,
  type HandCost, type MarginJob, type PeriodKey, type Summary,
} from '../lib/jobMargin';
import { todayET } from '../lib/board';

const $ = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }));
const pct = (v: number | null | undefined) => (v == null ? '—' : `${v.toFixed(1)}%`);
const monthLabel = (m: string) => new Date(`${m}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayLabel = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', timeZone: 'UTC' }) : '');
const MAT_SRC: Record<string, string> = { hand: 'hand-added', app: 'app proposal', none_needed: 'no materials on this work' };

/** Job margin (owner/admin only): share of revenue by period for counted jobs, what was left out and why,
 *  best and worst jobs, and a review list for hand-added costs. Read-only toward FieldRoutes. */
export default function MarginScreen({ onClose, userId }: { onClose: () => void; userId: string }) {
  const [tab, setTab] = useState<'periods' | 'jobs' | 'review'>('periods');
  const [jobs, setJobs] = useState<MarginJob[] | null>(null);
  const [costs, setCosts] = useState<HandCost[]>([]);
  const [err, setErr] = useState('');
  const reload = () => Promise.all([loadJobs(), loadHandCosts()]).then(([j, c]) => { setJobs(j); setCosts(c); }).catch(e => setErr((e as Error).message));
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
        : tab === 'periods' ? <Periods jobs={jobs} />
        : tab === 'jobs' ? <Ranked jobs={jobs} />
        : <Review jobs={jobs} costs={costs} userId={userId} onChange={reload} />}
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
              <ShareRow label="Materials" amount={s.materials} share={s.pct.materials} />
              <ShareRow label="Labor (crew + truck)" amount={s.labor} share={s.pct.labor} />
              <ShareRow label="Other (electrician, dumpster, commission…)" amount={s.other} share={s.pct.other} />
            </tbody>
          </table>
        )}
        {s.jobs > 0 && <div className="small">Average job {$(s.avgJob)} · average margin {$(s.avgMargin)}</div>}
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

function Periods({ jobs }: { jobs: MarginJob[] }) {
  const today = todayET();
  const [p, setP] = useState<PeriodKey>('last');
  const months = useMemo(() => periodMonths(p, today), [p, today]);
  const s = useMemo(() => summarize(jobs, months), [jobs, months]);
  const rows = useMemo(() => byMonth(jobs), [jobs]);
  return (
    <>
      <div className="chips">
        {PERIODS.map(x => <button key={x.key} className={`chip${p === x.key ? ' on' : ''}`} onClick={() => setP(x.key)}>{x.label}</button>)}
      </div>
      <SummaryCard s={s} />
      <section className="card">
        <h3>By month</h3>
        <table className="margin-table">
          <thead><tr><th>Month</th><th className="num">Counted</th><th className="num">Margin</th><th className="num">Labor</th><th className="num">Materials</th><th className="num">Left out</th><th className="num">Labor-only margin</th></tr></thead>
          <tbody>
            {rows.map(({ month, s: m }) => (
              <tr key={month}>
                <td>{monthLabel(month)}</td><td className="num">{m.jobs}</td><td className="num">{pct(m.pct.margin)}</td><td className="num">{pct(m.pct.labor)}</td>
                <td className="num">{pct(m.pct.materials)}</td><td className="num">{m.leftOutJobs}</td><td className="num">{pct(m.laborOnly.pct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="small muted">
          A job lands in the month its work finished. Revenue is the FieldRoutes invoice before tax. Labor is GPS on-site time × crew size × loaded rate
          (pay incl. bonus, payroll tax, workers' comp, health) plus truck cost. GPS starts mid-June 2026, so June is mostly left out.
        </p>
      </section>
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
  const full = rankJobs(jobs, months, 'full');
  const [basis, setBasis] = useState<'full' | 'labor'>(full.pool >= 5 ? 'full' : 'labor');
  const r = basis === 'full' ? full : rankJobs(jobs, months, 'labor');
  return (
    <>
      <div className="chips">
        {PERIODS.map(x => <button key={x.key} className={`chip${p === x.key ? ' on' : ''}`} onClick={() => setP(x.key)}>{x.label}</button>)}
      </div>
      <div className="chips">
        <button className={`chip${basis === 'full' ? ' on' : ''}`} onClick={() => setBasis('full')}>Full margin ({full.pool} jobs)</button>
        <button className={`chip${basis === 'labor' ? ' on' : ''}`} onClick={() => setBasis('labor')}>Labor-only margin</button>
      </div>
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

function Review({ jobs, costs, userId, onChange }: { jobs: MarginJob[]; costs: HandCost[]; userId: string; onChange: () => void }) {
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
        <h3>Jobs missing materials, last 3 months ({missing.length})</h3>
        <p className="small muted">Biggest first. Add the materials cost (supplier invoice, Home Depot receipt) and the job starts counting. Use "other" for an electrician, dumpster or commission.</p>
        {msg && <p className="warn small">{msg}</p>}
        {missing.slice(0, 60).map(j => (
          <div key={j.job_key} className="review-row">
            <div className="row-between" style={{ cursor: 'pointer' }} onClick={() => setOpen(open === j.job_key ? null : j.job_key)}>
              <div>
                <strong>{j.customer_name || j.address || j.customer_id}</strong> · {$(j.revenue)}
                <div className="small muted">{dayLabel(j.first_day)}–{dayLabel(j.last_day)} · {j.crews ?? ''} · labor {$(j.labor_cost)} · {j.work ?? j.job_type ?? ''}</div>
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
      <section className="card">
        <h3>How materials are known</h3>
        <p className="small">A job counts once its materials come from one of: an app proposal linked to the FieldRoutes job, a hand-added cost here, or work that uses no materials (removal, debris, discounts).
          FieldRoutes invoices don't carry reliable quantities or line prices, so past jobs can't be costed from them. Counted jobs show which: {Object.values(MAT_SRC).join(', ')}.</p>
        <p className="small muted">Margin: {$(jobs.filter(j => j.status === 'counted').reduce((a, j) => a + marginOf(j), 0))} across all counted jobs so far.</p>
      </section>
    </>
  );
}
