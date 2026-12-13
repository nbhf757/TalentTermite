import { useEffect, useState } from 'react';
import { CAL_ROWS, addDays, loadWeek, weekGrid, weekStart, type Appt } from '../lib/pipeline';
import { CREWS, CREW_DAY_TARGET, rainy, todayET, type Weather } from '../lib/board';

const $ = (v: number) => v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const $k = (v: number) => (v >= 1000 ? `$${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}K` : $(v));
const head = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
const lastName = (s: string | null) => { const p = (s ?? '').trim().split(/\s+/); return p.length > 1 && !/llc|inc|properties|group|realty|homes/i.test(s ?? '') ? p[p.length - 1] : (s ?? '—'); };

/** Week calendar, crew by day (Nathan 2026-12-13): who is where, what each day is worth against the daily goal. Read-only. */
export default function CalendarView({ dailyGoal = 29845, initial }: { dailyGoal?: number; initial?: { appts: Appt[]; weather: Weather[]; today: string } }) {
  const today = initial?.today ?? todayET();
  const [monday, setMonday] = useState(() => weekStart(today));
  const [data, setData] = useState<{ appts: Appt[]; weather: Weather[] } | null>(initial ?? null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (initial) return;
    setData(null);
    loadWeek(monday).then(setData).catch(e => setErr((e as Error).message));
  }, [monday, initial]);
  if (err) return <p className="warn small">{err}</p>;

  const g = data ? weekGrid(data.appts, monday) : null;
  const wx = (d: string) => data?.weather.find(w => w.day === d);
  return (
    <>
      <div className="row-between cal-nav">
        <button onClick={() => setMonday(addDays(monday, -7))}>‹ Prev</button>
        <strong>Week of {head(monday)}</strong>
        <span><button onClick={() => setMonday(weekStart(today))}>This week</button> <button onClick={() => setMonday(addDays(monday, 7))}>Next ›</button></span>
      </div>
      {!g ? <p className="muted">Loading…</p> : (
        <div className="cal-wrap">
          <table className="cal">
            <thead>
              <tr>
                <th />
                {g.days.map(d => {
                  const t = g.dayTotal[d], pct = Math.min(100, Math.round((t / dailyGoal) * 100));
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
              {CAL_ROWS.map(r => {
                const crew = CREWS.includes(r);
                return (
                  <tr key={r}>
                    <th className="rowhead">{r}</th>
                    {g.days.map(d => {
                      const list = g.cells[r][d], tot = g.cellTotal(r, d);
                      const light = crew && r !== 'Burke (floater)' && d >= today && tot < CREW_DAY_TARGET;
                      return (
                        <td key={d} className={`${light ? 'light' : ''} ${d === today ? 'today' : ''}`}>
                          {crew ? list.map(a => (
                            <div key={a.appointment_id} className={`blk ${a.status === 1 ? 'done' : a.status === -2 ? 'cxl' : a.is_reservice ? 'cb' : 'booked'}`}
                              title={`${a.customer_name ?? ''} · ${a.type_name ?? ''} · ${a.city ?? ''}`}>
                              <span className="blk-name">{lastName(a.customer_name)}</span>
                              <span className="blk-val">{a.is_reservice ? 'CB' : a.est_value ? $k(a.est_value) : ''}</span>
                            </div>
                          )) : list.length ? <div className="small muted">{list.filter(a => a.status === 0 || a.status === 1).length} stops</div> : null}
                          {(tot > 0 || light) && <div className={`cell-tot ${light ? 'warn-text' : ''}`}>{$k(tot)}</div>}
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
        <span className="light-key">Light crew day (under {$k(CREW_DAY_TARGET)})</span>
      </div>
      <p className="small muted">Header bar = the day's booked $ against the {$(dailyGoal)} daily goal. Estimated $ from FieldRoutes. Book or move jobs in FieldRoutes.</p>
    </>
  );
}
