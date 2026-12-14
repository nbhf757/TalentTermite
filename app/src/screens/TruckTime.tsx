import { useState } from 'react';
import { approveStop, driving, flagged, fmtMin, mapLink, pctOnSite, sum, workdays, type Stop, type Totals, type TimeData } from '../lib/crewTime';

const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
const fmtClock = (t: string) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}${h < 12 ? 'a' : 'p'}`; };

const PARTS = [
  { key: 'job', label: 'On a job', cls: 'tt-job' },
  { key: 'drive', label: 'Driving', cls: 'tt-drive' },
  { key: 'approved', label: 'Shop / supply', cls: 'tt-ok' },
  { key: 'break', label: 'Lunch', cls: 'tt-break' },
  { key: 'other', label: 'Parked elsewhere', cls: 'tt-other' },
] as const;

/** One stacked bar for a day: on a job, driving, approved stops, lunch, parked elsewhere. */
export function DayBar({ t, legend = false }: { t: Totals; legend?: boolean }) {
  const parts = { job: t.job, drive: driving(t), approved: t.approved, break: t.break, other: t.other };
  return <>
    <div className="tt-bar" role="img" aria-label={`${Math.round(pctOnSite(t) * 100)}% on a job site`}>
      {PARTS.map(p => parts[p.key] > 0 && <span key={p.key} className={p.cls} style={{ width: `${(parts[p.key] / t.span) * 100}%` }} />)}
    </div>
    {legend && <div className="tt-legend small">
      {PARTS.map(p => parts[p.key] > 0 && <span key={p.key}><i className={p.cls} /> {p.label} {fmtMin(parts[p.key])}</span>)}
    </div>}
  </>;
}

/** Where the crew's workdays went (Nathan 2026-12-14). Lead sees its own trucks' stops; the office can approve a stop's place. */
export default function TruckTime({ t, canApprove, onApproved }: { t: TimeData; canApprove: boolean; onApproved: () => void }) {
  const days = workdays(t);
  const [day, setDay] = useState(days[0]?.day);
  if (!days.length) return <section className="card"><p className="muted">No truck GPS for your crew yet. It loads overnight.</p></section>;
  const d = days.find(x => x.day === day) ?? days[0];
  const trucks = t.trucks.filter(x => x.day === d.day);
  const flags = trucks.flatMap(x => (x.stops ?? []).filter(s => flagged(s, t.rules)));
  const two = days.slice(0, 10);
  const avg = pctOnSite(sum(two));
  return (
    <section className="card truck-time">
      <div className="row-between"><b>{fmtDay(d.day)}</b><span><b className="tt-pct">{Math.round(pctOnSite(d) * 100)}%</b> <span className="small muted">of the day on a job site</span></span></div>
      <DayBar t={d} legend />
      {flags.length > 0 && <p className="small warn-text">⚠️ {flags.length} stop{flags.length === 1 ? '' : 's'} of {t.rules.flag_minutes}+ min that weren't a job: {fmtMin(flags.reduce((a, s) => a + s.minutes - (s.break ?? 0), 0))}.</p>}
      {trucks.map(x => (
        <details key={x.truck} className="tt-truck">
          <summary className="small"><b>{x.truck}</b> · {fmtClock(x.start)} to {fmtClock(x.end)} · {Math.round(pctOnSite(x) * 100)}% on site · tap for stops</summary>
          <ul className="tt-stops">{(x.stops ?? []).map((s, i) => <StopRow key={i} s={s} t={t} canApprove={canApprove} onApproved={onApproved} />)}</ul>
          <p className="small muted">Time between stops is driving (stops under 8 minutes count as driving).</p>
        </details>
      ))}
      <div className="tt-days">
        {two.map(x => (
          <button key={x.day} className={`tt-day${x.day === d.day ? ' on' : ''}`} onClick={() => setDay(x.day)}>
            <span className="small">{fmtDay(x.day).split(' ')[1]}</span>
            <DayBar t={x} />
            <span className="small">{Math.round(pctOnSite(x) * 100)}%</span>
          </button>
        ))}
      </div>
      <p className="small muted">Last {two.length} workdays: {Math.round(avg * 100)}% on a job site. Tap a day to see it. Shop and supply-house stops and one lunch (up to {t.rules.break_minutes} min) don't count against you. GPS loads overnight.</p>
    </section>
  );
}

function StopRow({ s, t, canApprove, onApproved }: { s: Stop; t: TimeData; canApprove: boolean; onApproved: () => void }) {
  const [msg, setMsg] = useState('');
  const flag = flagged(s, t.rules);
  const what = s.kind === 'job' ? s.label ?? 'Job' : s.kind === 'approved' ? s.label ?? 'Approved stop' : s.kind === 'break' ? 'Lunch break' : 'Parked (not a job)';
  const approve = async () => {
    const name = window.prompt('Name this place (e.g. "Home Depot, Virginia Beach")');
    if (!name || s.lat == null || s.lon == null) return;
    try { await approveStop(s.lat, s.lon, name); setMsg('Approved'); onApproved(); } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <li className={`tt-stop tt-${s.kind}${flag ? ' flag' : ''}`}>
      <span className="small">{fmtClock(s.start)}–{fmtClock(s.end)}</span> <b className="small">{fmtMin(s.minutes)}</b> {flag ? '⚠️ ' : ''}<span className="small">{what}</span>
      {s.kind === 'other' && s.break ? <span className="small muted"> (first {s.break} min = lunch)</span> : null}
      {s.lat != null && s.lon != null && <> · <a className="small" href={mapLink(s.lat, s.lon)} target="_blank" rel="noreferrer">map</a></>}
      {canApprove && (s.kind === 'other' || s.kind === 'break') && s.lat != null && <> · <button className="link small" onClick={approve}>Mark approved stop</button></>}
      {msg && <span className="small muted"> {msg}</span>}
    </li>
  );
}
