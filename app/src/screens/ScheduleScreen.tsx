import { useCallback, useEffect, useState } from 'react';
import MonthStrip from '../components/MonthStrip';
import {
  byDay, cachedSchedule, clock, customerName, loadPeople, loadSchedule, setEmployee, todayET,
  type Appointment, type PersonMatch, type ScheduleResult,
} from '../lib/schedule';

/** My schedule (Nathan 2026-12-10): the rep's FieldRoutes appointments; tap one to start a proposal for that customer. */
export default function ScheduleScreen({ myId, role, onStart }: { myId: string; role: string; onStart: (a: Appointment) => void }) {
  const seesOthers = ['admin', 'manager', 'office'].includes(role);
  const [who, setWho] = useState<string | undefined>(() => sessionStorage.getItem('talent_schedule_who') || undefined);
  const [res, setRes] = useState<ScheduleResult | null>(() => cachedSchedule(who));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [people, setPeople] = useState<PersonMatch[] | null>(null);
  const [showMatch, setShowMatch] = useState(false);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [matchNote, setMatchNote] = useState('');

  const load = useCallback(() => {
    setBusy(true); setErr('');
    loadSchedule(who).then(setRes).catch(e => setErr((e as Error).message)).finally(() => setBusy(false));
  }, [who]);
  useEffect(() => { setRes(cachedSchedule(who)); load(); }, [who, load]);
  useEffect(() => { if (seesOthers) loadPeople().then(setPeople).catch(() => setPeople(null)); }, [seesOthers]);

  const pick = (id: string) => {
    const v = id === myId ? undefined : id;
    if (v) sessionStorage.setItem('talent_schedule_who', v); else sessionStorage.removeItem('talent_schedule_who');
    setWho(v);
  };
  const saveMatch = async (p: PersonMatch) => {
    try {
      await setEmployee(p.profile_id, edits[p.profile_id] ?? '');
      setMatchNote(`Saved for ${p.full_name}.`);
      setPeople(await loadPeople()); setEdits(e => { const n = { ...e }; delete n[p.profile_id]; return n; });
      if ((who ?? myId) === p.profile_id) load();
    } catch (e) { setMatchNote((e as Error).message); }
  };

  const days = res ? byDay(res.appointments, todayET()) : [];
  const offline = !navigator.onLine;
  return (
    <div className="screen">
      <div className="row-between">
        <h2>{res && who ? `${res.person.full_name}'s schedule` : 'My schedule'}</h2>
        <button onClick={load} disabled={busy}>{busy ? 'Loading…' : 'Refresh'}</button>
      </div>
      <MonthStrip myId={myId} />
      {seesOthers && people && (
        <label className="block">Whose schedule
          <select value={who ?? myId} onChange={e => pick(e.target.value)}>
            {!people.some(p => p.profile_id === myId) && <option value={myId}>Me</option>}
            {people.map(p => <option key={p.profile_id} value={p.profile_id}>{p.full_name}{p.profile_id === myId ? ' (me)' : ''}{p.fr_employee_id ? '' : ' (not matched)'}</option>)}
          </select>
        </label>
      )}
      {err && <p className="warn small">{offline ? "You're offline. Showing the schedule saved on this device." : err}</p>}
      {res?.note && <p className="warn small">{res.note}</p>}
      {res && <p className="small muted">From FieldRoutes, next 7 days. Updated {new Date(res.loadedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.</p>}
      {!res && busy && <p className="muted">Loading your appointments…</p>}
      {res && !res.note && days.length === 0 && <p className="muted">No appointments in FieldRoutes for the next 7 days.</p>}
      {days.map(d => (
        <section key={d.date}>
          <h3 className="day-head">{d.label}</h3>
          {d.items.map(a => (
            <article key={a.appointment_id} className={`card appt${a.status === 'completed' ? ' done' : ''}`}>
              <div className="row-between">
                <strong>{clock(a.start) || a.time_window || 'Any time'}{a.end ? ` to ${clock(a.end)}` : ''}</strong>
                <span className="small muted">{a.type}{a.status === 'completed' ? ' · done' : ''}</span>
              </div>
              <div><strong>{customerName(a.customer)}</strong></div>
              {a.customer.address && <div className="small">
                <a href={`https://maps.google.com/?q=${encodeURIComponent([a.customer.address, a.customer.city, a.customer.state, a.customer.zip].filter(Boolean).join(', '))}`} target="_blank" rel="noreferrer">
                  {[a.customer.address, a.customer.city].filter(Boolean).join(', ')}
                </a>
              </div>}
              {a.customer.phone && <div className="small"><a href={`tel:${a.customer.phone.replace(/[^\d+]/g, '')}`}>{a.customer.phone}</a></div>}
              {a.notes && <div className="small muted appt-notes">{a.notes}</div>}
              <div className="chips">
                <button className="primary" onClick={() => onStart(a)}>Start proposal</button>
              </div>
            </article>
          ))}
        </section>
      ))}
      {role === 'admin' && people && (
        <section className="card">
          <button className="link" onClick={() => setShowMatch(!showMatch)}>{showMatch ? 'Hide' : 'Who is who'} (logins and their FieldRoutes employee)</button>
          {showMatch && <>
            <p className="small muted">Each login is matched to the FieldRoutes employee with the same first and last name. Type a FieldRoutes employee number to change a match, or clear it and save to match by name again.</p>
            <table className="results"><thead><tr><th>Login</th><th>FieldRoutes</th><th>Employee #</th><th /></tr></thead><tbody>
              {people.map(p => (
                <tr key={p.profile_id}>
                  <td>{p.full_name}<div className="small muted">{p.role}</div></td>
                  <td>{p.fr_name ?? <span className="warn-text">Not matched</span>}</td>
                  <td><input inputMode="numeric" value={edits[p.profile_id] ?? p.fr_employee_id ?? ''} onChange={e => setEdits({ ...edits, [p.profile_id]: e.target.value })} /></td>
                  <td><button disabled={edits[p.profile_id] === undefined} onClick={() => saveMatch(p)}>Save</button></td>
                </tr>
              ))}
            </tbody></table>
            {matchNote && <p className="small">{matchNote}</p>}
          </>}
        </section>
      )}
    </div>
  );
}
