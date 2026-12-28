import { CrewBadge } from '../components/CrewCrest';
import { useEffect, useMemo, useState } from 'react';
import CalendarView from './CalendarView';
import PipelineView from './PipelineView';
import MaterialsView from './MaterialsView';
import {
  CALLBACK_CAUSES, CREWS, CREW_DAY_TARGET, callbackSummary, loadBoard, loadCallbacks, monthPace, rainy, rankFill, summarizeDays, tagCallback, todayET, workdays,
  type Callback, type DayCrew, type Fill, type Weather,
} from '../lib/board';

const $ = (v: number) => v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', timeZone: 'UTC' });

/** Schedule board (Nathan 2026-12-13): is each upcoming day booked to the goal, and what can fill a short one. Read-only. */
export default function BoardScreen({ role, onClose }: { role: string; onClose: () => void }) {
  type Tab = 'calendar' | 'pipeline' | 'materials' | 'days' | 'callbacks';
  const [tab, setTabRaw] = useState<Tab>(() => (sessionStorage.getItem('talent_board_tab') as Tab | null) ?? 'calendar');
  const setTab = (t: Tab) => { setTabRaw(t); sessionStorage.setItem('talent_board_tab', t); };
  // Sales reps (John Tessier 2026-12-28): the crew calendar only, names and no dollars.
  if (role === 'rep') return (
    <div className="screen">
      <div className="row-between">
        <h2>Crew schedule</h2>
        <button onClick={onClose}>Back</button>
      </div>
      <CalendarView namesOnly />
    </div>
  );
  return (
    <div className="screen">
      <div className="row-between">
        <h2>Schedule board</h2>
        <button onClick={onClose}>Back</button>
      </div>
      <div className="chips">
        <button className={tab === 'calendar' ? 'primary' : ''} onClick={() => setTab('calendar')}>Calendar</button>
        <button className={tab === 'pipeline' ? 'primary' : ''} onClick={() => setTab('pipeline')}>Pipeline</button>
        <button className={tab === 'materials' ? 'primary' : ''} onClick={() => setTab('materials')}>Materials</button>
        <button className={tab === 'days' ? 'primary' : ''} onClick={() => setTab('days')}>Days vs goal</button>
        <button className={tab === 'callbacks' ? 'primary' : ''} onClick={() => setTab('callbacks')}>Callbacks</button>
      </div>
      {tab === 'calendar' ? <CalendarView /> : tab === 'pipeline' ? <PipelineView role={role} onMaterials={() => setTab('materials')} /> : tab === 'materials' ? <MaterialsView /> : tab === 'days' ? <Days /> : <Callbacks />}
    </div>
  );
}

function Days() {
  const today = todayET();
  const days = useMemo(() => workdays(today, 10), [today]);
  const [data, setData] = useState<Awaited<ReturnType<typeof loadBoard>> | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { loadBoard(today, days[days.length - 1]).then(setData).catch(e => setErr((e as Error).message)); }, [today, days]);

  if (err) return <p className="warn small">{err}</p>;
  if (!data) return <p className="muted">Loading…</p>;
  const pace = monthPace(data.days, today, data.goal.month);
  const sum = summarizeDays(data.days, days);
  const wx = (d: string) => data.weather.find(w => w.day === d);
  return (
    <>
      <section className="card">
        <strong>{new Date(`${today}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })} pace</strong>
        <div className="small">Done so far {$(pace.done)} + booked {$(pace.booked)} = <strong>{$(pace.projected)}</strong> of {$(data.goal.month)}.</div>
        {pace.gap > 0
          ? <div className="small warn-text">Short {$(pace.gap)}. The rest of the month needs {$(pace.neededPerDay)} a workday ({pace.workdaysLeft} left).</div>
          : <div className="small">On pace for the goal.</div>}
        <div className="small muted">Values are estimates from FieldRoutes (job price on the first visit, plan price on recurring visits, $0 for reservices). Updated {data.syncedAt ? new Date(data.syncedAt).toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', month: 'numeric', day: 'numeric' }) : 'never'}.</div>
      </section>

      {sum.map(d => {
        const short = data.goal.daily - d.total;
        const w = wx(d.day);
        return (
          <section key={d.day} className={`card${short > 0 ? ' stale' : ''}`}>
            <div className="row-between" onClick={() => setOpen(open === d.day ? null : d.day)} style={{ cursor: 'pointer' }}>
              <strong>{dayLabel(d.day)}{rainy(w) ? ' 🌧' : ''}</strong>
              <span>{$(d.total)} {short > 0 ? <span className="warn-text">({$(short)} short)</span> : '✓'}</span>
            </div>
            <div className="small">
              {CREWS.map(c => {
                const r = d.crews[c];
                const v = Number(r?.booked_value ?? 0);
                return <span key={c} className={v < CREW_DAY_TARGET && c !== 'Burke (floater)' ? 'warn-text' : ''}><CrewBadge crew={c} size={16} />{c} {$(v)} · </span>;
              })}
              <span>Pest, WDI and other {$(d.other)}</span>
            </div>
            {(d.cancelledValue > 0 || d.reservices > 0) && (
              <div className="small muted">{d.cancelledValue > 0 && <>Cancelled {$(d.cancelledValue)}. </>}{d.reservices > 0 && <>{d.reservices} callback visit{d.reservices > 1 ? 's' : ''} booked.</>}</div>
            )}
            {open === d.day && <FillFor crews={d.crews} fill={data.fill} weather={w} />}
          </section>
        );
      })}
      <p className="small muted">Tap a day for the fill list. Nothing here changes FieldRoutes; book the job there.</p>
    </>
  );
}

function FillFor({ crews, fill, weather }: { crews: Record<string, DayCrew | undefined>; fill: Fill[]; weather?: Weather }) {
  const light = CREWS.filter(c => c !== 'Burke (floater)' && Number(crews[c]?.booked_value ?? 0) < CREW_DAY_TARGET);
  const crew = light[0] ? crews[light[0]] : undefined;
  const center = crew?.center_lat && crew?.center_lng ? { lat: Number(crew.center_lat), lng: Number(crew.center_lng) } : null;
  const list = rankFill(fill, center, weather).slice(0, 8);
  return (
    <div className="lost-box">
      <div className="small"><strong>Light crews:</strong> {light.length ? light.join(', ') : 'none'}{rainy(weather) ? '. Rain likely: outdoor work left off.' : ''}</div>
      {list.length === 0 && <div className="small muted">No sold work is waiting for a date. Filling this day takes new sales or moving a later job up.</div>}
      {list.map(f => (
        <div key={f.subscription_id} className="small">
          <strong>{$(f.value)}</strong> {f.customer_name} · {f.service_type} · {f.city}{f.miles != null && light[0] ? ` · ${f.miles} mi from ${light[0]}'s stops` : ''}
          <span className="muted"> · {f.why === 'No Appointment' ? 'never booked' : f.why.toLowerCase()}, sold {f.sold_on}{f.phone ? ` · ${f.phone}` : ''}</span>
        </div>
      ))}
    </div>
  );
}

function Callbacks() {
  const since = useMemo(() => { const d = new Date(); d.setDate(d.getDate() - 30); return d.toISOString().slice(0, 10); }, []);
  const [list, setList] = useState<Callback[] | null>(null);
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState<Record<string, { cause: string; note: string }>>({});
  const load = () => loadCallbacks(since).then(setList).catch(e => setErr((e as Error).message));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (c: Callback) => {
    const e = edit[c.appointment_id];
    if (!e?.cause) return;
    try { await tagCallback(c.appointment_id, e.cause, e.note); setEdit(x => { const n = { ...x }; delete n[c.appointment_id]; return n; }); load(); }
    catch (er) { setErr((er as Error).message); }
  };

  if (err) return <p className="warn small">{err}</p>;
  if (!list) return <p className="muted">Loading…</p>;
  const s = callbackSummary(list);
  return (
    <>
      <section className="card">
        <strong>Last 30 days: {s.total} callback visits</strong>{s.untagged > 0 && <span className="warn-text"> · {s.untagged} need a cause</span>}
        <div className="small">By cause: {Object.entries(s.byCause).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · ') || 'none'}</div>
        <div className="small">By crew: {Object.entries(s.byCrew).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · ') || 'none'}</div>
      </section>
      {list.map(c => {
        const e = edit[c.appointment_id] ?? { cause: c.cause ?? '', note: c.tag_note ?? '' };
        return (
          <section key={c.appointment_id} className={`card${c.cause ? '' : ' stale'}`}>
            <div className="row-between"><strong>{c.customer_name ?? 'Customer'}</strong><span className="small">{dayLabel(c.day)}</span></div>
            <div className="small muted">{c.address}{c.city ? `, ${c.city}` : ''} · {c.type_name.replace('Reservice- ', '')} · {c.tech_name ?? ''} ({c.crew})</div>
            {c.notes && <div className="small">{c.notes}</div>}
            <div className="lost-box">
              <select value={e.cause} onChange={x => setEdit(v => ({ ...v, [c.appointment_id]: { ...e, cause: x.target.value } }))}>
                <option value="">Root cause…</option>
                {CALLBACK_CAUSES.map(k => <option key={k}>{k}</option>)}
              </select>
              <input placeholder="What happened? (optional)" value={e.note} onChange={x => setEdit(v => ({ ...v, [c.appointment_id]: { ...e, note: x.target.value } }))} />
              {edit[c.appointment_id] && <button className="primary" disabled={!e.cause} onClick={() => save(c)}>Save</button>}
            </div>
          </section>
        );
      })}
    </>
  );
}
