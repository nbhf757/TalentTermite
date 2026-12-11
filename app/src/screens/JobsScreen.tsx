import { useEffect, useMemo, useState } from 'react';
import { jobFlags, loadCostSettings, loadJobs, MISSING_TEXT, saveTicket, type CostSettings, type JobRow } from '../lib/jobs';
import { money as $ } from '../lib/proposalDoc';
import { autoStage, CHECK_LABEL, checksFor, daysInStage, loadNeeds, loadProgress, nextStage, saveProgress, STAGE_LABEL, STAGE_LIMIT_DAYS, STAGES, type CheckKey, type MaterialRow, type Needs, type Progress, type Stage } from '../lib/jobBoard';

/** Sold and open jobs. Board = sold jobs by stage (Nathan 2026-12-11). Office enters the FieldRoutes ticket; admins also see estimated cost and margin. */
export default function JobsScreen({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<JobRow[] | null>(null);
  const [settings, setSettings] = useState<CostSettings | null>(null);
  const [err, setErr] = useState('');
  const [show, setShow] = useState<'board' | 'sold' | 'open' | 'flagged'>('board');
  const [tickets, setTickets] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Record<string, string>>({});

  const load = () => {
    setErr('');
    Promise.all([loadJobs(), loadCostSettings()]).then(([r, s]) => { setRows(r); setSettings(s); }).catch(e => setErr((e as Error).message));
  };
  useEffect(load, []);

  const flagPct = settings?.margin_flag_pct ?? 45;
  const canSeeCosts = !!settings; // cost_settings is admin-only, so this is the admin check
  const shown = useMemo(() => (rows ?? []).filter(r =>
    show === 'sold' || show === 'board' ? r.status === 'signed' : show === 'open' ? r.status !== 'signed' : jobFlags(r, flagPct).length > 0), [rows, show, flagPct]);

  const sold = (rows ?? []).filter(r => r.status === 'signed');
  const costed = sold.filter(r => r.costing && r.costing.revenue > 0);
  const rev = costed.reduce((s, r) => s + r.costing!.revenue, 0), margin = costed.reduce((s, r) => s + r.costing!.margin, 0);

  const commit = async (r: JobRow) => {
    const v = tickets[r.id];
    if (v === undefined || v.trim() === (r.fr_ticket_id ?? '')) return;
    try { await saveTicket(r.id, v); setSaved(s => ({ ...s, [r.id]: 'Saved' })); setRows(rs => rs!.map(x => x.id === r.id ? { ...x, fr_ticket_id: v.trim() || null } : x)); }
    catch (e) { setSaved(s => ({ ...s, [r.id]: (e as Error).message })); }
  };

  return (
    <div className="screen">
      <div className="row-between">
        <h2>Jobs</h2>
        <button onClick={onClose}>Back</button>
      </div>
      {err && <p className="warn small">{navigator.onLine ? err : "You're offline. Jobs load when you have signal."}</p>}
      {!rows && !err && <p className="muted">Loading…</p>}
      {canSeeCosts && rows && (
        <p className="small">
          Last 6 months: {sold.length} sold, {$(rev)} revenue, estimated margin {rev > 0 ? `${Math.round((100 * margin) / rev)}%` : 'n/a'}.{' '}
          <span className="muted">Estimates use DRAFT hours and the costs in Prices &gt; Materials. Only admins see costs.</span>
        </p>
      )}
      <div className="chips">
        {(['board', 'sold', 'open', ...(canSeeCosts ? ['flagged'] as const : [])] as const).map(k => (
          <button key={k} className={show === k ? 'chip on' : 'chip'} onClick={() => setShow(k)}>
            {k === 'board' ? 'Board' : k === 'sold' ? 'Sold' : k === 'open' ? 'Open' : `Needs a look (${(rows ?? []).filter(r => jobFlags(r, flagPct).length).length})`}
          </button>
        ))}
      </div>
      {show === 'board' && rows && <JobBoard jobs={sold} costs={canSeeCosts} />}
      {show !== 'board' && rows && shown.length === 0 && <p className="muted">Nothing here.</p>}
      {show !== 'board' && shown.map(r => {
        const c = r.costing, flags = canSeeCosts ? jobFlags(r, flagPct) : [];
        return (
          <section key={r.id} className={`card open-row${flags.length ? ' stale' : ''}`}>
            <div className="row-between">
              <strong>#{r.number} {r.customer}</strong>
              <span>{$(r.total)}</span>
            </div>
            <div className="small muted">{r.address}{r.rep && <> · {r.rep}</>}{r.discount_pct > 0 && <> · {r.discount_pct}% off</>}</div>
            {canSeeCosts && c && (
              <details className="small">
                <summary>
                  Est. margin <strong className={c.margin_pct != null && c.margin_pct < flagPct ? 'warn-text' : ''}>{c.margin_pct == null ? 'n/a' : `${c.margin_pct.toFixed(0)}%`}</strong>
                  {' '}({$(c.margin)}){!c.complete && <span className="draft-tag">INCOMPLETE</span>}
                  {flags.length > 0 && <> · <span className="warn-text">{flags.join(', ')}</span></>}
                </summary>
                <div>Materials {$(c.material_cost)} (with tax) · Labor {c.person_hours} person-hours = {$(c.labor_cost)}{c.other_cost > 0 && <> · Outside {$(c.other_cost)}</>}</div>
                {c.missing.length > 0 && (
                  <div className="muted">Not counted yet: {c.missing.map(m => `${m.name}: ${m.note ? `${m.note} cost` : MISSING_TEXT[m.kind]}`).join("; ")}</div>
                )}
              </details>
            )}
            {r.status === 'signed' && (
              <label className="small ticket-row">FieldRoutes ticket #
                <input inputMode="numeric" value={tickets[r.id] ?? r.fr_ticket_id ?? ''} placeholder="add when booked"
                  onChange={e => { setTickets(t => ({ ...t, [r.id]: e.target.value })); setSaved(s => ({ ...s, [r.id]: '' })); }}
                  onBlur={() => commit(r)} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                {saved[r.id] && <span className={saved[r.id] === 'Saved' ? 'muted' : 'warn-text'}>{saved[r.id]}</span>}
              </label>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Sold jobs grouped by stage, with the readiness checklist, scheduled date and one button to move on. */
function JobBoard({ jobs, costs }: { jobs: JobRow[]; costs: boolean }) {
  const [prog, setProg] = useState<Map<string, Progress> | null>(null);
  const [needs, setNeeds] = useState<Map<string, Needs>>(new Map());
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState<Record<string, string>>({});
  const [hideDone, setHideDone] = useState(true);
  const ids = useMemo(() => jobs.map(j => j.id), [jobs]);
  useEffect(() => {
    Promise.all([loadProgress(ids), loadNeeds(ids)]).then(([p, n]) => { setProg(p); setNeeds(n); }).catch(e => setErr((e as Error).message));
  }, [ids]);
  if (err) return <p className="warn small">{err}</p>;
  if (!prog) return <p className="muted">Loading the board…</p>;

  const none: Needs = { financing: false, deposit: false, permit: false, materials: false };
  const get = (j: JobRow): Progress => prog.get(j.id) ?? { proposal_id: j.id, stage: 'sold', stage_times: j.signed_at ? { sold: j.signed_at } : {}, checklist: {}, scheduled_date: null, notes: null };
  const save = async (p: Progress) => {
    const before = prog.get(p.proposal_id);
    const now = new Date().toISOString();
    const next = { ...p, stage_times: p.stage_times[p.stage] ? p.stage_times : { ...p.stage_times, [p.stage]: now } };
    setProg(m => new Map(m!).set(p.proposal_id, next));
    try { await saveProgress(next); setMsg(s => ({ ...s, [p.proposal_id]: '' })); }
    catch (e) { if (before) setProg(m => new Map(m!).set(p.proposal_id, before)); setMsg(s => ({ ...s, [p.proposal_id]: (e as Error).message })); }
  };
  const tick = (p: Progress, n: Needs, k: CheckKey, v: boolean) => {
    const checklist = { ...p.checklist, [k]: v };
    save({ ...p, checklist, stage: autoStage(p.stage, n, checklist) });
  };
  const stages: Stage[] = hideDone ? STAGES.filter(s => s !== 'costed') : [...STAGES];

  return (
    <div className="board">
      <p className="small muted">
        {STAGES.map(s => `${STAGE_LABEL[s]} ${jobs.filter(j => get(j).stage === s).length}`).join(' · ')}{' '}
        <button className="link" onClick={() => setHideDone(h => !h)}>{hideDone ? 'Show costed' : 'Hide costed'}</button>
      </p>
      {stages.map(stage => {
        const list = jobs.filter(j => get(j).stage === stage);
        return (
          <section key={stage} className="board-stage">
            <h3>{STAGE_LABEL[stage]} <span className="muted">({list.length})</span></h3>
            {list.length === 0 && <p className="small muted">None.</p>}
            {list.map(j => {
              const p = get(j), n = needs.get(j.id) ?? none, nx = nextStage(p, n, p.checklist);
              const days = daysInStage(p), late = days != null && STAGE_LIMIT_DAYS[stage] != null && days > STAGE_LIMIT_DAYS[stage]!;
              return (
                <div key={j.id} className={`card open-row${late ? ' stale' : ''}`}>
                  <div className="row-between"><strong>#{j.number} {j.customer}</strong><span>{$(j.total)}</span></div>
                  <div className="small muted">{j.address}{j.rep && <> · {j.rep}</>}{days != null && <> · <span className={late ? 'warn-text' : ''}>{days} {days === 1 ? 'day' : 'days'} here</span></>}{j.fr_ticket_id ? <> · FR #{j.fr_ticket_id}</> : <> · <span className="warn-text">no FieldRoutes ticket yet</span></>}</div>
                  {STAGES.indexOf(stage) <= STAGES.indexOf('ready') && checksFor(n).length > 0 && (
                    <div className="chips">
                      {checksFor(n).map(k => (
                        <label key={k} className={p.checklist[k] ? 'chip on' : 'chip'}>
                          <input type="checkbox" checked={!!p.checklist[k]} onChange={e => tick(p, n, k, e.target.checked)} /> {CHECK_LABEL[k]}
                        </label>
                      ))}
                    </div>
                  )}
                  {n.bom && <Materials bom={n.bom} costs={costs} />}
                  {(stage === 'ready' || stage === 'scheduled') && (
                    <label className="small ticket-row">Scheduled date
                      <input type="date" value={p.scheduled_date ?? ''} onChange={e => save({ ...p, scheduled_date: e.target.value || null, stage: e.target.value && stage === 'ready' ? 'scheduled' : p.stage })} />
                    </label>
                  )}
                  <div className="row-between small">
                    <span className="muted">{nx.why ?? ''}</span>
                    {nx.stage && <button onClick={() => save({ ...p, stage: nx.stage! })}>Move to {STAGE_LABEL[nx.stage]}</button>}
                  </div>
                  {msg[j.id] && <p className="warn-text small">{msg[j.id]}</p>}
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}

/** The job's materials list (Nathan 2026-12-11): what to order, for which items, from whom. Costs for admins only. */
function Materials({ bom, costs }: { bom: NonNullable<Needs['bom']>; costs: boolean }) {
  const short = (n: string) => n.replace(/\s*\(.*\)$/, '');
  return (
    <details className="materials">
      <summary className="small">Materials ({bom.rows.length}){bom.has_draft ? ' · some quantities DRAFT' : ''}{costs && bom.est_cost != null ? ` · est. ${$(bom.est_cost)}` : ''}</summary>
      <table className="small">
        <thead><tr><th>Order</th><th>Material</th><th>For</th><th>Supplier</th>{costs && <th>Cost</th>}</tr></thead>
        <tbody>
          {bom.rows.map((r: MaterialRow, i) => (
            <tr key={i}>
              <td><strong>{r.order}</strong> {r.unit}{r.draft ? ' *' : ''}</td>
              <td>{r.material}</td>
              <td className="muted">{r.for_items.map(short).join(', ')}</td>
              <td className="muted">{r.supplier ?? ''}</td>
              {costs && <td>{r.cost == null ? '' : $(r.cost)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {bom.has_draft && <p className="small muted">* DRAFT recipe: check the quantity before ordering.</p>}
      {bom.no_recipe.length > 0 && <p className="small warn-text">No materials set up for: {bom.no_recipe.map(short).join(', ')}.</p>}
    </details>
  );
}
