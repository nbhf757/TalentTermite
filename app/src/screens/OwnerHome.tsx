import { useEffect, useState } from 'react';
import { dialArc, dialPoint, loadOwnerHome, money, paceGoal, projected, TANK_FULL_WEEKS, tankShare, tankWeeks, vsPace, type OwnerHome as Data } from '../lib/ownerHome';

const dayName = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
const monthName = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });

/** Nathan's home screen (Nathan 2026-12-16): a snapshot when he opens the app. Only logins in public.home_users get it. */
export default function OwnerHome() {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    const go = () => loadOwnerHome().then(x => { setD(x); setErr(''); }).catch(e => setErr((e as Error).message));
    go(); const t = window.setInterval(go, 5 * 60 * 1000); return () => window.clearInterval(t);
  }, []);
  if (err) return <p className="warn small">{navigator.onLine ? err : "You're offline. The numbers load when you have signal."}</p>;
  if (!d) return <p className="muted">Loading today…</p>;
  return (
    <div className="screen owner-home">
      <div className="oh-date">{dayName(d.today)}</div>
      <div className="oh-grid">
        <Booked d={d} />
        <GoalDial d={d} />
        <GasTank d={d} />
      </div>
      <p className="small muted">From FieldRoutes (read only){d.synced_at ? `, synced ${new Date(d.synced_at).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })}` : ''}.
        Booked = today's FieldRoutes schedule (ticket value). New sales = contract value, synced overnight. Month = completed work this month (FieldRoutes ticket value), goal ${money(d.month.goal)}.
        Gas tank = one-time jobs sold and not started yet; full = {TANK_FULL_WEEKS} weeks of crew work at the crews' day goals.</p>
    </div>
  );
}

function Booked({ d }: { d: Data }) {
  const b = d.booked_today, s = d.scheduled_today;
  const soldWhen = !b.day ? '' : b.day === d.today ? 'today' : new Date(`${b.day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  return (
    <section className="card oh-card oh-booked">
      <div className="oh-label">Booked today</div>
      <div className="oh-big">{money(s.amount)}</div>
      <div className="small muted">on today's schedule · {s.done} of {s.jobs} visits done</div>
      <div className="oh-foot">New sales {soldWhen}: <strong>{money(b.amount)}</strong> <span className="muted">({b.deals} sale{b.deals === 1 ? '' : 's'})</span></div>
      {b.items.length > 0 && (
        <ul className="oh-list">
          {b.items.slice(0, 5).map((i, k) => <li key={k}><span>{i.customer}<small>{[i.service, i.rep].filter(Boolean).join(' · ')}</small></span><strong>{money(i.amount)}</strong></li>)}
          {b.items.length > 5 && <li className="muted small">+{b.items.length - 5} more</li>}
        </ul>
      )}
    </section>
  );
}

function GoalDial({ d }: { d: Data }) {
  const m = d.month;
  const share = m.goal > 0 ? m.done / m.goal : 0;
  const pace = m.goal > 0 ? paceGoal(m) / m.goal : 0;
  const ahead = vsPace(m);
  const [px1, py1] = dialPoint(pace, 62), [px2, py2] = dialPoint(pace, 92);
  const [lx, ly] = dialPoint(pace, 100);
  return (
    <section className="card oh-card oh-dial">
      <div className="oh-label">{monthName(m.start)} revenue vs goal</div>
      <svg viewBox="0 -16 200 186" className="oh-dial-svg" role="img" aria-label={`${money(m.done)} of ${money(m.goal)}`}>
        <path d={dialArc(0, 1, 78)} className="oh-dial-track" />
        {share > 0.001 && <path d={dialArc(0, Math.min(share, 1), 78)} className={`oh-dial-fill${ahead >= 0 ? ' ahead' : ' behind'}`} />}
        <line x1={px1} y1={py1} x2={px2} y2={py2} className="oh-pace-tick" />
        <text x={lx} y={ly} className="oh-pace-txt" textAnchor={Math.abs(lx - 100) < 12 ? 'middle' : lx < 100 ? 'end' : 'start'} dominantBaseline={ly < 40 ? 'auto' : 'middle'}>pace</text>
        <text x="100" y="96" className="oh-dial-num" textAnchor="middle">{money(m.done, true)}</text>
        <text x="100" y="116" className="oh-dial-sub" textAnchor="middle">of {money(m.goal, true)} · {Math.round(share * 100)}%</text>
      </svg>
      <div className={`oh-pace ${ahead >= 0 ? 'good' : 'bad'}`}>{ahead >= 0 ? 'Ahead of pace' : 'Behind pace'} by {money(Math.abs(ahead))}</div>
      <div className="small muted">Pace today {money(paceGoal(m))} · workday {m.workdays_done} of {m.workdays} · on track for {money(projected(m))}
        {m.last_year ? ` · last ${monthName(m.start)} ${money(m.last_year)}` : ''}</div>
    </section>
  );
}

function GasTank({ d }: { d: Data }) {
  const b = d.backlog;
  const share = tankShare(b), weeks = tankWeeks(b);
  const low = weeks < 1.5;
  const h = 120, fillH = Math.round(h * share);
  return (
    <section className="card oh-card oh-tank">
      <div className="oh-label">Sold, not installed yet</div>
      <div className="oh-tank-row">
        <svg viewBox="0 0 90 160" className="oh-tank-svg" role="img" aria-label={`${weeks.toFixed(1)} weeks of work in the tank`}>
          <rect x="10" y="20" width="60" height={h + 10} rx="10" className="oh-tank-body" />
          <rect x="15" y={25 + (h - fillH)} width="50" height={fillH} rx="6" className={`oh-tank-fuel${low ? ' low' : ''}`} />
          {[0.25, 0.5, 0.75].map(t => <line key={t} x1="62" x2="70" y1={25 + h * (1 - t)} y2={25 + h * (1 - t)} className="oh-tank-mark" />)}
          <rect x="28" y="8" width="24" height="12" rx="3" className="oh-tank-cap" />
          <text x="76" y="30" className="oh-tank-ef">F</text>
          <text x="76" y={25 + h} className="oh-tank-ef">E</text>
        </svg>
        <div>
          <div className="oh-big">{money(b.amount)}</div>
          <div className={low ? 'bad' : 'good'}><strong>{weeks.toFixed(1)} weeks</strong> of install work</div>
          <div className="small muted">{b.jobs} job{b.jobs === 1 ? '' : 's'}{b.oldest ? ` · oldest sold ${new Date(`${b.oldest}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}` : ''}</div>
          <div className="small muted">1 week = {money(b.week_goal)} (crews' day goals)</div>
        </div>
      </div>
    </section>
  );
}
