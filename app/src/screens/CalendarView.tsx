import { useEffect, useState } from 'react';
import JobDetailSheet from './JobDetailSheet';
import { addDays, defaultWeek, loadWeek, loadWeekNames, shortName, weekGrid, type Appt } from '../lib/pipeline';
import { CREWS, CREW_DAY_TARGET, rainy, todayET, type Weather } from '../lib/board';

const $ = (v: number) => v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const $k = (v: number) => (v >= 1000 ? `$${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}K` : $(v));
const head = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', timeZone: 'UTC' });

/** Week calendar, crew by day (Nathan 2026-12-13): who is where, what each day is worth against the daily goal. Read-only.
 *  namesOnly (sales reps, John Tessier 2026-12-28): crews and customer names, no dollars, no job details. */
export default function CalendarView({ dailyGoal = 29845, initial, namesOnly = false }: { dailyGoal?: number; initial?: { appts: Appt[]; weather: Weather[]; today: string }; namesOnly?: boolean }) {
  const today = initial?.today ?? todayET();
  const [monday, setMonday] = useState(() => defaultWeek(today));
  const [data, setData] = useState<{ appts: Appt[]; weather: Weather[] } | null>(initial ?? null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    if (initial) return;
    setData(null);
    (namesOnly ? loadWeekNames(monday) : loadWeek(monday)).then(setData).catch(e => setErr((e as Error).message));
  }, [monday, initial, namesOnly]);
  if (err) return <p className="warn small">{err}</p>;

  const g = data ? weekGrid(data.appts, monday) : null;
  const wx = (d: string) => data?.weather.find(w => w.day === d);
  return (
    <>
      <div className="row-between cal-nav">
        <button onClick={() => setMonday(addDays(monday, -7))}>‹ Prev</button>
        <strong>Week of {head(monday)}</strong>
        <span><button onClick={() => setMonday(defaultWeek(today))}>This week</button> <button onClick={() => setMonday(addDays(monday, 7))}>Next ›</button></span>
      </div>
      {!g ? <p className="muted">Loading…</p> : (
        <div className="cal-wrap">
          <table className="cal">
            <thead>
              <tr>
                <th />
                {g.days.map(d => {
                  const t = g.dayTotal[d], pct = Math.min(100, Math.round((t / dailyGoal) * 100));
                  if (namesOnly) return <th key={d} className={d === today ? 'today' : ''}><div>{head(d)}</div></th>;
                  return (
                    <th key={d} className={d === today ? 'today' : ''}>
                      <div>{head(d)}{rainy(wx(d)) ? ' 🌧' : ''}</div>
                      <div className={t < dailyGoal ? 'warn-text' : 'ok-text'}>{$k(t)}</div>
                      <div className="bar"><span style={{ width: `${pct}%`, background: t >= dailyGoal ? '#16a34a' : pct >= 75 ? '#d97706' : '#dc2626' }} /></div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {g.rows.filter(r => !namesOnly || (r !== 'Pest' && r !== 'WDI')).map(r => {
                const crew = r !== 'Pest' && r !== 'WDI';
                return (
                  <tr key={r}>
                    <th className="rowhead">{r}</th>
                    {g.days.map(d => {
                      const list = g.cells[r][d], tot = g.cellTotal(r, d);
                      const light = !namesOnly && CREWS.includes(r) && r !== 'Burke (floater)' && d >= today && tot < CREW_DAY_TARGET;
                      return (
                        <td key={d} className={`${light ? 'light' : ''} ${d === today ? 'today' : ''}`}>
                          {crew ? list.map(a => (
                            <div key={a.appointment_id} {...(namesOnly ? {} : { role: 'button', tabIndex: 0, onClick: () => setOpen(a.appointment_id), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter') setOpen(a.appointment_id); } })} className={`blk ${a.status === 1 ? 'done' : a.status === -2 ? 'cxl' : a.is_reservice ? 'cb' : 'booked'}${!a.is_reservice && !a.est_value ? ' minor' : ''}`}
                              title={`${a.customer_name ?? ''} · ${a.type_name ?? ''} · ${a.city ?? ''}${(a.job_days ?? 1) > 1 ? ` · job split over ${a.job_days} crew-days` : ''}`}>
                              <span className="blk-name">{shortName(a.customer_name, a.type_name)}</span>
                              <span className="blk-val">{namesOnly ? <span className="muted">{a.is_reservice ? 'CB' : (a.type_name ?? '').replace(/^General Service-? ?/, '').slice(0, 14)}</span> : <>{(a.job_days ?? 1) > 1 && <span className="split">÷{a.job_days} </span>}{a.is_reservice ? 'CB' : a.est_value ? $k(a.est_value) : <span className="muted">{(a.type_name ?? '').replace(/^General Service-? ?/, '').slice(0, 10)}</span>}</>}</span>
                            </div>
                          )) : list.length ? <div className="stops"><strong>{$k(tot)}</strong> · {list.length} stops</div> : null}
                          {!namesOnly && (tot > 0 || light) && crew && <div className={`cell-tot ${light ? 'warn-text' : ''}`}>{$k(tot)}</div>}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="legend small">
        <span className="blk booked">Booked</span><span className="blk done">Done</span><span className="blk cb">Callback</span><span className="blk cxl">Cancelled</span>
        {!namesOnly && <span className="light-key">Light crew day (under {$k(CREW_DAY_TARGET)})</span>}
      </div>
      {namesOnly ? <p className="small muted">Crew schedule from FieldRoutes: who is booked and what is done, by crew and day. Book or move jobs through the office.</p> : <p className="small muted">Header bar = the day's booked $ against the {$(dailyGoal)} daily goal. A multi-day job's $ is split evenly across its crew-days (÷3 = one of 3). Estimated $ from FieldRoutes. Tap a job to see what's on it. Book or move jobs in FieldRoutes.</p>}
      {open && <JobDetailSheet appointmentId={open} onClose={() => setOpen(null)} />}
    </>
  );
}
