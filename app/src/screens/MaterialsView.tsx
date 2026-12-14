import { useEffect, useMemo, useState } from 'react';
import JobDetailSheet from './JobDetailSheet';
import { byDay, byWeek, gaps, hasAnything, loadMaterials, type JobMats, type MatTotal } from '../lib/boardMaterials';
import { addDays, defaultWeek } from '../lib/pipeline';
import { todayET } from '../lib/board';

const head = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
const WEEKS = 4;

/** Materials for scheduled work (Nathan 2026-12-14): by day, or added up for the week. Read-only, no costs. */
export default function MaterialsView({ initial }: { initial?: { jobs: JobMats[]; today: string } }) {
  const today = initial?.today ?? todayET();
  const monday = defaultWeek(today);
  const to = addDays(monday, 7 * WEEKS - 1);
  const [jobs, setJobs] = useState<JobMats[] | null>(initial?.jobs ?? null);
  const [err, setErr] = useState('');
  const [mode, setMode] = useState<'day' | 'week'>(() => (sessionStorage.getItem('talent_mat_mode') as 'day' | 'week' | null) ?? 'day');
  const [crew, setCrew] = useState('All');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { if (!initial) loadMaterials(today, to).then(setJobs).catch(e => setErr((e as Error).message)); }, [today, to, initial]);
  const pick = (m: 'day' | 'week') => { setMode(m); sessionStorage.setItem('talent_mat_mode', m); };

  const shown = useMemo(() => (jobs ?? []).filter(hasAnything).filter(j => j.first_day >= today && (crew === 'All' || j.crew === crew)), [jobs, crew, today]);
  const crews = useMemo(() => ['All', ...new Set((jobs ?? []).filter(hasAnything).map(j => j.crew))], [jobs]);
  if (err) return <p className="warn small">{err}</p>;
  if (!jobs) return <p className="muted">Loading…</p>;
  const g = gaps(shown);

  return (
    <div className="mats">
      <div className="row-between">
        <div className="chips">
          <button className={mode === 'day' ? 'chip on' : 'chip'} onClick={() => pick('day')}>By day</button>
          <button className={mode === 'week' ? 'chip on' : 'chip'} onClick={() => pick('week')}>Week totals</button>
        </div>
        <select value={crew} onChange={e => setCrew(e.target.value)} aria-label="Crew">
          {crews.map(c => <option key={c} value={c}>{c === 'All' ? 'All crews' : c}</option>)}
        </select>
      </div>
      <p className="small muted">Jobs starting today through {head(to)}. A job's materials show on the day it starts. Quantities come from the price book recipes, rounded up to whole units to buy.</p>

      {(g.unsized.length > 0 || g.noRecipe.length > 0) && (
        <section className="card">
          {g.unsized.length > 0 && <div className="small"><strong>Measure first</strong> (FieldRoutes has no size for these): {g.unsized.map(x => `${x.name} (${x.jobs})`).join(', ')}</div>}
          {g.noRecipe.length > 0 && <div className="small muted" style={{ marginTop: 4 }}><strong>No materials set up yet</strong> (Prices &gt; Materials): {g.noRecipe.map(x => `${x.name} (${x.jobs})`).join(', ')}</div>}
        </section>
      )}

      {shown.length === 0 && <p className="muted">No scheduled jobs need materials in these weeks.</p>}
      {mode === 'day'
        ? byDay(shown).map(d => (
            <section key={d.day} className="card">
              <div className="row-between"><strong>{head(d.day)}</strong><span className="small muted">{d.jobs.length} job{d.jobs.length > 1 ? 's' : ''}</span></div>
              <Totals rows={d.totals} />
              {d.jobs.map(j => <JobLine key={j.job_key} j={j} onOpen={() => setOpen(j.appointment_id)} />)}
            </section>
          ))
        : byWeek(shown).map(w => (
            <section key={w.monday} className="card">
              <div className="row-between"><strong>Week of {head(w.monday)}</strong><span className="small muted">{w.jobs.length} job{w.jobs.length > 1 ? 's' : ''}</span></div>
              <Totals rows={w.totals} showJobs />
              <details className="small"><summary>Jobs this week</summary>
                {w.jobs.map(j => <JobLine key={j.job_key} j={j} day onOpen={() => setOpen(j.appointment_id)} />)}
              </details>
            </section>
          ))}
      {open && <JobDetailSheet appointmentId={open} onClose={() => setOpen(null)} />}
      <p className="small muted">* DRAFT recipe: check the quantity before ordering. From FieldRoutes, refreshed every 30 minutes on weekdays.</p>
    </div>
  );
}

function Totals({ rows, showJobs = false }: { rows: MatTotal[]; showJobs?: boolean }) {
  if (!rows.length) return <p className="small muted">Nothing we can count yet for these jobs.</p>;
  return (
    <table className="mat-table small">
      <thead><tr><th>Buy</th><th>Material</th>{showJobs && <th className="num">Jobs</th>}</tr></thead>
      <tbody>
        {rows.map(r => (
          <tr key={`${r.material}|${r.unit}`}>
            <td className="nowrap"><strong>{r.order}</strong> {r.unit}{r.draft ? ' *' : ''}</td>
            <td>{r.material}</td>
            {showJobs && <td className="num">{r.jobs}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function JobLine({ j, day = false, onOpen }: { j: JobMats; day?: boolean; onOpen: () => void }) {
  const what = j.rows.map(m => `${Math.round(m.need * 100) / 100} ${m.unit} ${m.material}`).join(' · ');
  return (
    <div className="mat-job" role="button" tabIndex={0} onClick={onOpen}>
      <div className="small"><strong>{j.customer_name ?? 'Customer'}</strong> <span className="muted">· {j.crew}{j.city ? ` · ${j.city}` : ''}{day ? ` · ${head(j.first_day)}` : ''}</span></div>
      {what && <div className="small muted">{what}</div>}
      {j.unsized.length > 0 && <div className="small warn-text">Measure: {j.unsized.join(', ')}</div>}
      {j.no_recipe.length > 0 && <div className="small muted">No materials set up: {j.no_recipe.join(', ')}</div>}
    </div>
  );
}
