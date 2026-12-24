import { useCallback, useEffect, useState } from 'react';
import JobDetailSheet from './JobDetailSheet';
import PrepOwners from '../components/PrepOwners';
import { STAGE_INFO, STEPS, callbacks, groupStages, jobNote, kpis, loadPipeline, stepState, waiting, type Appt, type Job } from '../lib/pipeline';
import { todayET } from '../lib/board';
import { loadPrep, prepByJob, prepDue, prepSummary, type PrepStep } from '../lib/prep';

const ROWS = 10;
const $ = (v: number) => v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const short = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', timeZone: 'UTC' }) : '');

/** Production board (Heartwood-style): every sold job in a colored stage section with count and $ total, and its prep steps. */
export default function PipelineView({ role = '', initial, onMaterials }: {
  role?: string; initial?: { jobs: Job[]; appts: Appt[]; today: string; prep?: PrepStep[] }; onMaterials?: () => void;
}) {
  const today = initial?.today ?? todayET();
  const [data, setData] = useState<{ jobs: Job[]; appts: Appt[] } | null>(initial ?? null);
  const [err, setErr] = useState('');
  const [closed, setClosed] = useState<Record<string, boolean>>({ paid: true });
  const [all, setAll] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState<{ appointmentId?: string; subscriptionId?: string; name?: string | null } | null>(null);
  const [prepRows, setPrepRows] = useState<PrepStep[]>(initial?.prep ?? []);
  const [prepErr, setPrepErr] = useState('');
  const [onlyPrep, setOnlyPrep] = useState(false);
  const refreshPrep = useCallback(() => {
    loadPrep().then(p => { setPrepRows(p); setPrepErr(''); }).catch(() => setPrepErr('Prep steps did not load. Close the Board and open it again.'));
  }, []);
  useEffect(() => { if (!initial) refreshPrep(); }, [initial, refreshPrep]);
  useEffect(() => { if (!initial) loadPipeline(today).then(setData).catch(e => setErr((e as Error).message)); }, [today, initial]);
  if (err) return <p className="warn small">{err}</p>;
  if (!data) return <p className="muted">Loading…</p>;
  const k = kpis(data.jobs, data.appts, today);
  const prep = prepByJob(prepRows);
  const due = prepDue(data.jobs, prep, today);
  const groups = groupStages(onlyPrep ? data.jobs.filter(j => prepSummary(prep.get(j.subscription_id)).open.length > 0) : data.jobs, today);
  const cbAll = callbacks(data.appts, today);
  const cbs = [...cbAll.filter(c => c.status === 0), ...cbAll.filter(c => c.status !== 0).reverse()];
  const toggle = (s: string) => setClosed(c => ({ ...c, [s]: !c[s] }));

  return (
    <>
      <div className="kpis">
        <Tile label="Sold, needs a date" value={$(k.needsDate.total)} sub={`${k.needsDate.count} jobs${k.needsDate.stale ? ` · ${k.needsDate.stale} waiting 2+ wks` : ''}`} tone={k.needsDate.count ? 'red' : ''} />
        <Tile label="Starts in 7 days, prep open" value={String(due.count)} sub={due.count ? `${due.steps} steps to finish` : 'nothing missing'} tone={due.count ? 'amber' : ''} />
        <Tile label="Crews booked, next 14 days" value={$(k.next14.total)} sub={`${k.next14.count} visits`} />
        <Tile label="In progress" value={String(k.inProgress.count)} sub="today or multi-day" />
        <Tile label="Done, not paid" value={$(k.unpaid.total)} sub={`${k.unpaid.count} jobs${k.unpaid.over30 ? ` · ${k.unpaid.over30} over 30 days` : ''}`} tone={k.unpaid.over30 ? 'amber' : ''} />
        <Tile label="Callbacks booked" value={String(k.callbacks.count)} sub="crew return visits" tone={k.callbacks.count ? 'pink' : ''} />
      </div>
      <div className="prep-bar">
        {onMaterials && <button className="chip big" onClick={onMaterials}>📦 Materials for scheduled work</button>}
        <button className={`chip big${onlyPrep ? ' on' : ''}`} aria-pressed={onlyPrep} onClick={() => setOnlyPrep(x => !x)}>Only jobs with open prep</button>
      </div>
      {prepErr && <p className="warn small">{prepErr}</p>}
      {['admin', 'manager'].includes(role) && <PrepOwners onSaved={refreshPrep} />}

      {groups.map(g => (
        <section key={g.stage} className="stage" style={{ borderLeftColor: STAGE_INFO[g.stage].color }}>
          <button className="stage-head" onClick={() => toggle(g.stage)}>
            <span className="chev">{closed[g.stage] ? '▸' : '▾'}</span>
            <strong>{STAGE_INFO[g.stage].label}</strong>
            <span className="count" style={{ background: STAGE_INFO[g.stage].color }}>{g.count}</span>
            <span className="stage-total">{$(g.total)}{g.stage === 'unpaid' ? ' owed' : ''}</span>
          </button>
          {!closed[g.stage] && <p className="small muted pad">{STAGE_INFO[g.stage].hint}</p>}
          {!closed[g.stage] && (g.list.length === 0
            ? <p className="small muted pad">Nothing here.</p>
            : <div className="jobs">
                {(all[g.stage] ? g.list : g.list.slice(0, ROWS)).map(j => <JobRow key={j.subscription_id} j={j} prep={prep.get(j.subscription_id)} today={today} onOpen={() => setOpen({ subscriptionId: j.subscription_id, name: j.customer_name })} />)}
                {g.list.length > ROWS && <button className="show-all" onClick={() => setAll(a => ({ ...a, [g.stage]: !a[g.stage] }))}>{all[g.stage] ? 'Show fewer' : `Show all ${g.list.length}`}</button>}
              </div>)}
        </section>
      ))}

      <section className="stage" style={{ borderLeftColor: STAGE_INFO.callback.color }}>
        <button className="stage-head" onClick={() => toggle('callback')}>
          <span className="chev">{closed.callback ? '▸' : '▾'}</span>
          <strong>{STAGE_INFO.callback.label}</strong>
          <span className="count" style={{ background: STAGE_INFO.callback.color }}>{cbs.length}</span>
          <span className="stage-total">{cbs.filter(c => c.status === 0).length} booked ahead</span>
        </button>
        {!closed.callback && <p className="small muted pad">{STAGE_INFO.callback.hint}</p>}
        {!closed.callback && <div className="jobs">{(all.callback ? cbs : cbs.slice(0, ROWS)).map(c => (
          <div key={c.appointment_id} className="job click" role="button" tabIndex={0} onClick={() => setOpen({ appointmentId: c.appointment_id })}>
            <div className="job-name"><strong>{c.customer_name ?? 'Customer'}</strong><div className="small muted">{c.type_name}</div></div>
            <div className="small">{c.city}</div>
            <div className="small">{c.crew}</div>
            <div className="small">{c.status === 1 ? 'Done' : 'Booked'} {short(c.day)}</div>
          </div>))}
          {cbs.length > ROWS && <button className="show-all" onClick={() => setAll(a => ({ ...a, callback: !a.callback }))}>{all.callback ? 'Show fewer' : `Show all ${cbs.length}`}</button>}
        </div>}
      </section>
      {open && <JobDetailSheet {...open} onClose={() => { setOpen(null); if (!initial) refreshPrep(); }} />}
      <p className="small muted">From FieldRoutes, refreshed every 30 minutes on weekdays (payments nightly). Tap a job to mark its prep steps. Nothing here changes FieldRoutes.</p>
    </>
  );
}

function Tile({ label, value, sub, tone = '' }: { label: string; value: string; sub: string; tone?: string }) {
  return <div className={`kpi ${tone}`}><div className="kpi-label">{label}</div><div className="kpi-value">{value}</div><div className="kpi-sub">{sub}</div></div>;
}

function JobRow({ j, prep, today, onOpen }: { j: Job; prep?: PrepStep[]; today: string; onOpen: () => void }) {
  const note = jobNote(j);
  const steps = stepState(j);
  const w = waiting(j, today);
  const done = steps.filter(s => s === 'done').length;
  return (
    <div className="job click" role="button" tabIndex={0} onClick={onOpen} onKeyDown={e => { if (e.key === 'Enter') onOpen(); }}>
      <div className="job-name">
        <strong>{j.customer_name ?? 'Customer'}</strong>
        <div className="small muted">{done} of {STEPS.length} steps done</div>
      </div>
      <div className="steps">{STEPS.map((s, i) => <span key={s} className={`step ${steps[i]}`}>{s}</span>)}</div>
      <div className="small job-svc">{j.service_type}<div className="muted">{j.city}</div></div>
      <div className="small job-when">
        {j.next_day ? <>{short(j.next_day)}<div className="muted">{j.next_crew && j.next_crew !== 'Other' ? j.next_crew : j.next_tech ?? ''}</div></>
          : w != null ? <span className={w > 14 ? 'warn-text' : ''}>{w} days {j.stage === 'unscheduled' ? 'since sold' : 'since done'}</span> : j.last_done ? `Done ${short(j.last_done)}` : ''}
      </div>
      <div className="job-val"><strong>{$(j.stage === 'unpaid' && j.balance != null ? j.balance : j.value)}</strong>{j.stage === 'unpaid' && j.balance != null && j.invoice_total != null && j.balance < j.invoice_total ? <div className="small muted">of {$(j.invoice_total)}</div> : null}</div>
      <PrepLine j={j} prep={prep} today={today} />
      {note && <div className="small job-note">{note}</div>}
    </div>
  );
}

/** One line under the job: how far prep is and what is still open. Red when the crew starts within 3 days. */
function PrepLine({ j, prep, today }: { j: Job; prep?: PrepStep[]; today: string }) {
  const p = prepSummary(prep, j.next_day, today);
  if (!p.total) return null;
  // Real estate jobs already done only carry the closing date, which is when they get paid.
  if (j.stage === 'unpaid') return <div className="small prep-line">{p.closing ? <>Closing {short(p.closing)}</> : <span className="muted">No closing date yet</span>}</div>;
  return (
    <div className={`small prep-line${p.open.length ? (p.soon ? ' soon' : ' open') : ''}`}>
      <strong>Prep {p.done} of {p.total}</strong>
      {p.open.length ? <> · Still open: {p.open.map(s => s.label).join(', ')}</> : <> · All set</>}
      {p.closing && <> · Closing {short(p.closing)}</>}
    </div>
  );
}
