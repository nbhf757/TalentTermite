import { CrewBadge } from '../components/CrewCrest';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { CALLBACK_CAUSES, tagCallback, todayET } from '../lib/board';
import {
  asManager, callbackStats, dayGrade, leftGrade, clock, doorRows, fromMins, loadService, materialLogging, materialTotals, ranges, repeatIssues, shortCause, todayStatus, weekdays,
  type ServiceCallback, type ServiceData,
} from '../lib/service';
import MaterialsView from './MaterialsView';

type Tab = 'door' | 'callbacks' | 'materials' | 'load';
type Range = 'week' | 'last' | 'd30' | 'd90';

const dayHead = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const qty = (n: number) => (Math.round(n * 10) / 10).toLocaleString();
const money = (n: number) => `$${Math.round(n).toLocaleString()}`;

/** Service manager view (Nathan 2026-12-15, for Ian Shiner): out the door and on time, callback causes, crew material use. */
export default function ServiceScreen({ onClose, initial }: { onClose?: () => void; initial?: ServiceData }) {
  const today = initial?.today ?? todayET();
  const r = useMemo(() => ranges(today), [today]);
  const [tab, setTabRaw] = useState<Tab>(() => (sessionStorage.getItem('talent_sv_tab') as Tab | null) ?? 'door');
  const [range, setRangeRaw] = useState<Range>(() => (sessionStorage.getItem('talent_sv_range') as Range | null) ?? 'week');
  const [data, setData] = useState<ServiceData | null>(initial ?? null);
  const [err, setErr] = useState('');
  // Nathan 2026-12-17: admins can flip to exactly what Ian (service manager, not admin) sees.
  const [asIan, setAsIanRaw] = useState(() => sessionStorage.getItem('talent_sv_as_ian') === '1');
  const setAsIan = (v: boolean) => { setAsIanRaw(v); sessionStorage.setItem('talent_sv_as_ian', v ? '1' : '0'); };
  const shown = data && data.admin && asIan ? asManager(data) : data;
  const setTab = (t: Tab) => { setTabRaw(t); sessionStorage.setItem('talent_sv_tab', t); };
  const setRange = (x: Range) => { setRangeRaw(x); sessionStorage.setItem('talent_sv_range', x); };
  const load = useCallback(() => {
    if (initial) return;
    setErr('');
    loadService(r[range].from, r[range].to).then(setData).catch(e => setErr((e as Error).message));
  }, [r, range, initial]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="screen sv">
      <div className="row-between">
        <div>
          <h2 style={{ marginBottom: 2 }}>Service</h2>
          <div className="small muted">Out the door, callbacks and materials · {r[range].label.toLowerCase()}</div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {data?.admin && <button className={`sv-asian${asIan ? ' on' : ''}`} onClick={() => setAsIan(!asIan)}>{asIan ? '← My view' : '👁 See it as Ian'}</button>}
          {onClose && <button onClick={onClose}>Back</button>}
        </div>
      </div>
      {data?.admin && asIan && <p className="sv-asian-note small">You're seeing the Service tab the way Ian sees it: same crews, callbacks and Accept buttons, but no material costs. Ian lands on this tab when he opens the app.</p>}
      <div className="sv-seg" role="tablist">
        {(Object.keys(r) as Range[]).map(k => <button key={k} className={range === k ? 'on' : ''} onClick={() => setRange(k)}>{r[k].label}</button>)}
      </div>
      {err && <p className="warn small">{err}</p>}
      {!data && !err && <p className="muted">Loading…</p>}
      {data && shown && <>
        <Kpis d={shown} onTab={setTab} />
        <div className="sv-tabs">
          <button className={tab === 'door' ? 'on' : ''} onClick={() => setTab('door')}>🚚 Out the door</button>
          <button className={tab === 'callbacks' ? 'on' : ''} onClick={() => setTab('callbacks')}>🔁 Callbacks{shown.callbacks.some(c => !c.cause) && <span className="sv-dot" />}</button>
          <button className={tab === 'materials' ? 'on' : ''} onClick={() => setTab('materials')}>🧱 Materials used</button>
          <button className={tab === 'load' ? 'on' : ''} onClick={() => setTab('load')}>📦 Load list</button>
        </div>
        {tab === 'door' && <Door d={shown} />}
        {tab === 'callbacks' && <Callbacks d={shown} onSaved={load} />}
        {tab === 'materials' && <Materials d={shown} />}
      </>}
      {tab === 'load' && <div className="sv-load"><p className="small muted">What each job needs, from the signed proposal or FieldRoutes items and the material recipes. Use it to load trucks the night before.</p><MaterialsView /></div>}
    </div>
  );
}

function Kpis({ d, onTab }: { d: ServiceData; onTab: (t: Tab) => void }) {
  const rows = doorRows(d).filter(x => x.kind === 'crew');
  const onTime = rows.reduce((s, x) => s + x.onTime, 0), graded = rows.reduce((s, x) => s + x.graded, 0);
  const kept = d.windows.reduce((s, w) => s + w.kept, 0), missed = d.windows.reduce((s, w) => s + w.missed, 0);
  const cb = callbackStats(d);
  const ml = materialLogging(d);
  const tone = (good: boolean | null) => (good == null ? '' : good ? ' good' : ' bad');
  return (
    <div className="sv-kpis">
      <button className={`sv-kpi${tone(graded ? onTime / graded >= 0.8 : null)}`} onClick={() => onTab('door')}>
        <span className="sv-kpi-label">{d.rules.leave_by ? `Out by ${clock(d.rules.leave_by)} + first job by ${clock(d.rules.ontime_target)}` : `At first job by ${clock(d.rules.ontime_target)}`}</span>
        <span className="sv-kpi-value">{pct(onTime, graded)}</span>
        <span className="sv-kpi-sub">{onTime} of {graded} crew days</span>
      </button>
      <button className={`sv-kpi${tone(kept + missed ? missed / (kept + missed) <= 0.05 : null)}`} onClick={() => onTab('door')}>
        <span className="sv-kpi-label">Arrival windows kept</span>
        <span className="sv-kpi-value">{pct(kept, kept + missed)}</span>
        <span className="sv-kpi-sub">{missed} missed of {kept + missed} with a window</span>
      </button>
      <button className={`sv-kpi${tone(cb.crew.per100 == null ? null : cb.crew.per100 < 20)}`} onClick={() => onTab('callbacks')}>
        <span className="sv-kpi-label">Crew callbacks per 100 jobs</span>
        <span className="sv-kpi-value">{cb.crew.per100 ?? '–'}</span>
        <span className="sv-kpi-sub">{cb.total} callbacks · {cb.untagged ? <b className="warn-text">{cb.untagged} need a cause</b> : 'all tagged'}</span>
      </button>
      <button className={`sv-kpi${tone(ml.pct == null ? null : ml.pct >= 80)}`} onClick={() => onTab('materials')}>
        <span className="sv-kpi-label">Crew jobs with materials logged</span>
        <span className="sv-kpi-value">{ml.pct == null ? '–' : `${ml.pct}%`}</span>
        <span className="sv-kpi-sub">{ml.logged} of {ml.done} since {dayHead(d.materials_since)}</span>
      </button>
    </div>
  );
}

const GRADE_TEXT = { ok: 'on time', close: 'missed one', late: 'late', none: '' } as const;

function Door({ d }: { d: ServiceData }) {
  const rows = doorRows(d);
  const allDays = weekdays(d.from, d.to);
  const days = allDays.slice(-10);
  const now = todayStatus(d);
  const t = d.rules.ontime_target, lb = d.rules.leave_by;
  return (
    <>
      {now.length > 0 && (
        <section className="card sv-today">
          <div className="row-between"><h3>Today</h3><span className="small muted">{d.gps_synced ? `GPS as of ${clock(d.gps_synced.slice(11))}` : d.crews_only ? 'Crew trucks update hourly' : 'Crew trucks update hourly; pest techs overnight'}</span></div>
          <div className="sv-today-grid">
            {now.map(x => (
              <div key={x.who} className={`sv-now ${x.state}`}>
                <div className="sv-now-who">{x.who}</div>
                <div className="sv-now-line">{x.state === 'waiting' ? (x.has_gps ? 'Not rolling yet' : x.kind === 'pest' ? 'GPS comes in overnight' : 'No GPS yet today') : <>Left {clock(x.left_at)}{x.first_arrive && <> · first job {clock(x.first_arrive)}</>}</>}</div>
                <div className="sv-now-tag">{x.state === 'rolling' ? 'On the way' : x.state === 'waiting' ? `${x.appts} jobs booked` : GRADE_TEXT[x.state as 'ok' | 'close' | 'late']}</div>
              </div>
            ))}
          </div>
        </section>
      )}
      <section className="card">
        <h3>Left the shop → at first job</h3>
        <p className="small muted" style={{ marginTop: 0 }}>From truck GPS. {lb ? <>Crews: green = out of the shop by {clock(lb)} and at the first job by {clock(t)}, amber = one of the two, red = neither. A red left time missed {clock(lb)}. Pest techs: green = at the first job by {clock(t)}.</> : <>Green = at the first job by {clock(t)}, red = later.</>} Drive = leaving to first job.</p>
        {allDays.length > days.length && <p className="small muted">Showing the last {days.length} workdays; averages cover the whole range.</p>}
        <div className="table-wrap">
          <table className="sv-grid">
            <thead><tr><th>Who</th>{days.map(x => <th key={x}>{dayHead(x)}</th>)}<th>On time</th><th>Avg left</th><th>Avg drive</th></tr></thead>
            <tbody>
              {rows.map((row, i) => <Fragment key={row.who}>
                {(i === 0 || rows[i - 1].kind !== row.kind) && <tr className="sv-group"><td colSpan={days.length + 4}>{row.kind === 'crew' ? 'Crews' : 'Pest techs'}</td></tr>}
                <tr>
                  <th className="sv-who"><CrewBadge crew={row.who} size={18} />{row.who}</th>
                  {days.map(day => {
                    const c = row.cells[day];
                    if (!c) return <td key={day} className="sv-off">–</td>;
                    const gr = dayGrade(c, d.rules), lg = leftGrade(c, d.rules);
                    return (
                      <td key={day} className={`sv-cell ${gr}`} title={`${c.appts} jobs`}>
                        {c.left_at || c.first_arrive ? <><span className={`sv-left${lg === false ? ' miss' : ''}`}>{clock(c.left_at)}</span><span className="sv-arr">{clock(c.first_arrive)}</span></>
                          : <span className="muted small">{day === d.today ? '…' : c.has_gps ? 'no stop' : 'no GPS'}</span>}
                      </td>
                    );
                  })}
                  <td className="sv-num">{row.graded ? `${row.onTime}/${row.graded}` : '–'}</td>
                  <td className="sv-num">{fromMins(row.avgLeave)}</td>
                  <td className="sv-num">{row.avgDrive == null ? '–' : `${row.avgDrive} min`}</td>
                </tr>
              </Fragment>)}
            </tbody>
          </table>
        </div>
      </section>
      <section className="card">
        <h3>Promised arrival windows</h3>
        <p className="small muted" style={{ marginTop: 0 }}>Appointments with a time window in FieldRoutes, checked against when the truck pulled up. Crews' 8:00 starts are left out (the {clock(t)} first-job rule covers them).</p>
        <div className="sv-bars">
          {d.windows.filter(w => w.kept + w.missed > 0).map(w => {
            const n = w.kept + w.missed;
            return (
              <div key={w.who} className="sv-bar-row">
                <span className="sv-bar-name">{w.who}</span>
                <span className="sv-bar"><span className="sv-bar-fill good" style={{ width: `${(w.kept / n) * 100}%` }} /><span className="sv-bar-fill bad" style={{ width: `${(w.missed / n) * 100}%` }} /></span>
                <span className="sv-bar-n">{w.missed ? <b className="cb-text">{w.missed} late</b> : 'all kept'} <span className="muted">of {n}</span></span>
              </div>
            );
          })}
        </div>
        {d.late.length > 0 && <>
          <h3>Late arrivals</h3>
          <div className="sv-list">
            {d.late.map(l => (
              <div key={l.id} className="sv-item">
                <div className="row-between"><strong>{l.customer ?? 'Customer'}</strong><span className="sv-late">{l.late_min} min late</span></div>
                <div className="small muted">{dayHead(l.day)} · {l.who} · window {clock(l.window.slice(0, 5))}–{clock(l.window.slice(6))} · arrived {clock(l.arrive)}{l.address ? ` · ${l.address}` : ''}</div>
              </div>
            ))}
          </div>
        </>}
      </section>
    </>
  );
}

function Bars({ rows, tone }: { rows: [string, number][]; tone?: (k: string) => string }) {
  const max = Math.max(1, ...rows.map(r => r[1]));
  return (
    <div className="sv-bars">
      {rows.map(([k, v]) => (
        <div key={k} className="sv-bar-row">
          <span className="sv-bar-name">{k}</span>
          <span className="sv-bar"><span className={`sv-bar-fill ${tone?.(k) ?? 'ink'}`} style={{ width: `${(v / max) * 100}%` }} /></span>
          <span className="sv-bar-n"><b>{v}</b></span>
        </div>
      ))}
    </div>
  );
}

function Callbacks({ d, onSaved }: { d: ServiceData; onSaved: () => void }) {
  const s = callbackStats(d);
  const [edit, setEdit] = useState<Record<string, { cause: string; note: string }>>({});
  const [show, setShow] = useState<'todo' | 'all'>(s.untagged ? 'todo' : 'all');
  const [err, setErr] = useState('');
  const save = async (c: ServiceCallback) => {
    const e = edit[c.id];
    if (!e?.cause) return;
    try { await tagCallback(c.id, e.cause, e.note); setEdit(x => { const n = { ...x }; delete n[c.id]; return n; }); onSaved(); }
    catch (er) { setErr((er as Error).message); }
  };
  const [busy, setBusy] = useState(false);
  const accept = async (cs: ServiceCallback[]) => {
    setBusy(true); setErr('');
    try { for (const c of cs) if (c.suggested) await tagCallback(c.id, c.suggested, edit[c.id]?.note ?? ''); onSaved(); }
    catch (er) { setErr((er as Error).message); }
    finally { setBusy(false); }
  };
  const repeats = repeatIssues(d);
  const list = d.callbacks.filter(c => show === 'all' || !c.cause);
  return (
    <>
      <div className="two-col sv-two">
        <section className="card">
          <h3>Why we went back</h3>
          <Bars rows={s.byCause} tone={k => (k === 'Needs a cause' ? 'warn' : k === 'Workmanship' ? 'bad' : 'ink')} />
          {s.untagged > 0 && <p className="small warn-text">{s.untagged} of {s.total} still need a cause. Tag them below so the crew game and this chart are right.</p>}
          {s.bySuggested.length > 0 && <>
            <div className="sv-sugg-h">Suggested from the notes and photos <span className="muted">(not confirmed)</span></div>
            <Bars rows={s.bySuggested} tone={() => 'sugg'} />
          </>}
        </section>
        <section className="card">
          <h3>Whose original job</h3>
          <Bars rows={s.byOwner} />
          <p className="small muted">The crew that last worked the house before the callback (truck GPS first, then the schedule). Crews: {s.crew.callbacks} callbacks on {s.crew.jobs} jobs = <b>{s.crew.per100 ?? '–'} per 100</b> (goal under 20).{d.crews_only ? '' : ` Pest: ${s.pest.callbacks} on ${s.pest.jobs} visits.`}</p>
        </section>
      </div>
      {repeats.length > 0 && (
        <section className="card">
          <h3>What keeps coming back</h3>
          <p className="small muted" style={{ marginTop: 0 }}>The same kind of repair on two or more callbacks, by the crew that did the original job. Counts workmanship, equipment and material causes, including suggestions nobody has confirmed yet.</p>
          <div className="table-wrap">
            <table className="sv-mat">
              <thead><tr><th>Repair</th><th>Callbacks</th><th>Confirmed</th><th>Original crew</th></tr></thead>
              <tbody>
                {repeats.map(x => (
                  <tr key={x.issue}>
                    <td>{x.issue}</td><td className="sv-num"><b>{x.total}</b></td><td className="sv-num">{x.confirmed}</td>
                    <td className="small">{x.crews.map(([k, v]) => `${k} ${v}`).join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <section className="card">
        <div className="row-between">
          <h3>Callback visits</h3>
          <div className="sv-seg small-seg">
            <button className={show === 'todo' ? 'on' : ''} onClick={() => setShow('todo')}>Need a cause ({s.untagged})</button>
            <button className={show === 'all' ? 'on' : ''} onClick={() => setShow('all')}>All ({s.total})</button>
          </div>
        </div>
        {err && <p className="warn small">{err}</p>}
        {s.toAccept.length > 0 && show === 'todo' && (
          <div className="sv-accept-all">
            <span className="small">{s.toAccept.length} have a high-confidence suggestion. Check a few, then accept the rest in one tap.</span>
            <button className="primary" disabled={busy} onClick={() => accept(s.toAccept)}>{busy ? 'Saving…' : `Accept ${s.toAccept.length} high-confidence`}</button>
          </div>
        )}
        {list.length === 0 && <p className="muted small">Nothing here. Every callback in this range has a cause.</p>}
        <div className="sv-list">
          {list.map(c => {
            const e = edit[c.id] ?? { cause: c.cause ?? '', note: c.note ?? '' };
            return (
              <div key={c.id} className={`sv-item${c.cause ? '' : ' todo'}`}>
                <div className="row-between"><strong>{c.customer ?? 'Customer'}</strong><span className={`pill${c.cause ? '' : ' warn-pill'}`}>{shortCause(c.cause)}</span></div>
                <div className="small muted">
                  {dayHead(c.day)} · {c.type.replace(/^Reservice-\s*/, '')} · ran by {c.tech ?? c.ran_by}
                  {c.owner && c.ran_by !== 'Pest' && <> · original job <b>{c.owner}</b>{c.owner_day ? ` ${dayHead(c.owner_day)}` : ''}</>}
                  {c.orig_type && <> ({c.orig_type})</>}
                </div>
                {c.address && <div className="small muted">{c.address}</div>}
                {c.notes && <div className="small sv-notes">{c.notes}</div>}
                {!c.cause && c.suggested && (
                  <div className="sv-sugg">
                    <span>💡 Suggested: <b>{shortCause(c.suggested)}</b> <span className={`sv-conf ${c.suggested_conf}`}>{c.suggested_conf === 'med' ? 'medium' : c.suggested_conf}</span>
                      {c.suggested_why && <span className="muted"> · {c.suggested_why}</span>}</span>
                    <button disabled={busy} onClick={() => accept([c])}>Accept</button>
                  </div>
                )}
                <div className="lost-box">
                  <select value={e.cause} onChange={x => setEdit(v => ({ ...v, [c.id]: { ...e, cause: x.target.value } }))}>
                    <option value="">Root cause…</option>
                    {CALLBACK_CAUSES.map(k => <option key={k}>{k}</option>)}
                  </select>
                  <input placeholder="What happened? (optional)" value={e.note} onChange={x => setEdit(v => ({ ...v, [c.id]: { ...e, note: x.target.value } }))} />
                  {edit[c.id] && <button className="primary" disabled={!e.cause} onClick={() => save(c)}>Save</button>}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}

function Materials({ d }: { d: ServiceData }) {
  const ml = materialLogging(d);
  const totals = materialTotals(d);
  const [all, setAll] = useState(false);
  const unlogged = all ? d.materials.unlogged : d.materials.unlogged.slice(0, 12);
  return (
    <>
      <section className="card">
        <h3>Who's logging materials</h3>
        <p className="small muted" style={{ marginTop: 0 }}>Crew leads log what they used from the job card ("Materials used"). Finished crew jobs since {dayHead(d.materials_since)}.</p>
        <div className="sv-bars">
          {d.materials.by_crew.map(c => (
            <div key={c.crew} className="sv-bar-row">
              <span className="sv-bar-name">{c.crew}</span>
              <span className="sv-bar"><span className={`sv-bar-fill ${c.done && c.logged / c.done >= 0.8 ? 'good' : 'warn'}`} style={{ width: `${c.done ? (c.logged / c.done) * 100 : 0}%` }} /></span>
              <span className="sv-bar-n"><b>{c.logged}</b> <span className="muted">of {c.done}</span></span>
            </div>
          ))}
        </div>
        {ml.done === 0 && <p className="small muted">No finished crew jobs in this range yet.</p>}
      </section>
      <section className="card">
        <h3>Used vs. planned</h3>
        {totals.length === 0 ? <p className="small muted">Nothing logged in this range yet. As leads log, each material shows what was used against what the recipes planned for those same jobs.</p> : (
          <div className="table-wrap">
            <table className="sv-mat">
              <thead><tr><th>Material</th><th>Used</th><th>Planned</th><th>Diff</th>{d.admin && <th>Cost</th>}<th>Crews</th></tr></thead>
              <tbody>
                {totals.map(m => (
                  <tr key={`${m.material}|${m.unit}`}>
                    <td>{m.material}{m.uncosted && <span className="pill warn-pill" title="Typed in by the crew. Add it to the material list so it gets a cost.">not in list</span>}</td>
                    <td className="sv-num">{qty(m.qty)} {m.unit ?? ''}</td>
                    <td className="sv-num">{m.planned ? qty(m.planned) : '–'}</td>
                    <td className={`sv-num ${m.planned && m.diff > m.planned * 0.15 ? 'cb-text' : m.planned && m.diff < 0 ? 'ok-text' : ''}`}>{m.planned ? `${m.diff > 0 ? '+' : ''}${qty(m.diff)}` : ''}</td>
                    {d.admin && <td className="sv-num">{m.cost != null ? money(m.cost) : '–'}</td>}
                    <td className="small muted">{m.crews.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {d.materials.unlogged.length > 0 && (
        <section className="card">
          <h3>Finished jobs with no materials log ({d.materials.unlogged.length})</h3>
          <div className="sv-list">
            {unlogged.map(u => (
              <div key={u.id} className="sv-item compact">
                <span><strong>{u.customer ?? 'Customer'}</strong> <span className="small muted">· {u.type}</span></span>
                <span className="small muted">{u.crew} · {dayHead(u.day)}</span>
              </div>
            ))}
          </div>
          {d.materials.unlogged.length > unlogged.length && <button className="link" onClick={() => setAll(true)}>Show all {d.materials.unlogged.length}</button>}
        </section>
      )}
    </>
  );
}
