import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  askForWork, checkOff, credit, crewDays, leaderboard, loadGame, smsLink, streaks, weekStart,
  type CheckResult, type GameData, type Visit,
} from '../lib/crewGame';
import { expectedHours, loadTime, type TimeData } from '../lib/crewTime';
import { loadMaterials, type JobMats } from '../lib/boardMaterials';
import { cleanWeek, clockLine, loadList, navLink, todayJobs, weekRace } from '../lib/crewToday';
import { Ring, VisitCard } from './CrewGameScreen';

const addDay = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
const fmtTime = (t?: string) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const wx = (d: GameData, day: string) => {
  const w = d.weather.find(x => x.day === day);
  if (!w) return '';
  const p = w.precip_prob ?? 0;
  return (w.precip_in ?? 0) >= 0.25 || p >= 60 ? `🌧️ ${p}% rain` : p >= 30 ? `🌦️ ${p}% rain` : '☀️';
};
const fmtNeed = (n: number) => (Math.round(n * 10) / 10).toString();

/**
 * The crew lead's one screen (Nathan 2026-12-15): today's jobs as big cards, the truck load list, and where the crew stands
 * this week. Everything else (leaderboard, last 3 weeks, callbacks, badges, truck time) is one tap away on the full page.
 */
export default function CrewToday({ onFull, preview, previewTime, previewMats }: {
  onFull: () => void; preview?: GameData; previewTime?: TimeData; previewMats?: JobMats[];
}) {
  const [data, setData] = useState<GameData | null>(preview ?? null);
  const [time, setTime] = useState<TimeData | null>(previewTime ?? null);
  const [mats, setMats] = useState<JobMats[] | null>(previewMats ?? null);
  const [err, setErr] = useState('');
  const [more, setMore] = useState<string | null>(null); // the job showing Part done / Couldn't
  const [loaded, setLoaded] = useState<Record<string, boolean>>({});

  const load = useCallback(() => {
    if (preview) return;
    setErr('');
    loadGame().then(d => {
      setData(d);
      loadTime(d.crew).then(setTime).catch(() => setTime(null));
      loadMaterials(d.today, d.today).then(js => setMats(js.filter(j => j.crew === d.crew || j.crew.startsWith(`${d.crew} (`)))).catch(() => setMats(null));
    }).catch(e => setErr((e as Error).message));
  }, [preview]);
  useEffect(() => { load(); }, [load]);

  // Ticks on the load list stay on this phone for the day.
  const tickKey = data ? `talent_load_${data.crew}_${data.today}` : '';
  useEffect(() => { if (tickKey) { try { setLoaded(JSON.parse(localStorage.getItem(tickKey) ?? '{}')); } catch { setLoaded({}); } } }, [tickKey]);
  const tick = (k: string) => { const n = { ...loaded, [k]: !loaded[k] }; setLoaded(n); try { localStorage.setItem(tickKey, JSON.stringify(n)); } catch { /* private mode */ } };

  const save = async (v: Visit, result: CheckResult | null, did: string[] = [], reason?: string, note?: string) => {
    if (!data) return;
    setData({ ...data, visits: data.visits.map(x => x.id === v.id ? { ...x, check: result ? { result, did, reason, note } : undefined } : x) });
    if (preview) return;
    try { await checkOff(v.id, result, did, reason, note); }
    catch (e) { setErr(navigator.onLine ? `Not saved: ${(e as Error).message}` : "You're offline. Tap it again when you have signal."); load(); }
  };

  const ask = (day: string) => {
    if (!data) return;
    const num = data.rules.office_text;
    if (num) window.location.href = smsLink(num, `${data.crew} has room ${day === data.today ? 'today' : day}. Any work we can pick up?`);
    setData({ ...data, asks: [...(data.asks ?? []), { day, crew: data.crew, at: new Date().toISOString() }] });
    if (!preview) askForWork(day).catch(e => setErr(`Text opened, but the ask wasn't logged: ${(e as Error).message}`));
  };

  const view = useMemo(() => {
    if (!data) return null;
    const days = crewDays(data, data.crew);
    const today = days.find(x => x.day === data.today);
    const tomorrow = days.find(x => x.day > data.today && x.booked > 0);
    const monday = weekStart(data.today);
    return { today, tomorrow, jobs: todayJobs(today), streak: streaks(days).current, race: weekRace(leaderboard(data), data.crew),
      week: cleanWeek(days, monday, data.today) };
  }, [data]);

  if (err && !data) return <div className="screen"><p className="warn-text">{err}</p></div>;
  if (!data || !view) return <div className="screen"><p className="muted">Loading your day…</p></div>;
  const { today, jobs } = view;
  const goal = today?.goal ?? data.rules.day_points ?? 100;
  const net = today?.net ?? 0;
  const pct = goal ? Math.max(0, net / goal) : 0;
  const met = net >= goal * data.rules.met_pct / 100;
  const list = mats ? loadList(mats) : null;
  const doneCount = jobs.filter(v => !v.reservice && (credit(v, data.today, data.rules).points > 0 || v.check?.result === 'done' || v.status === 1)).length;
  const work = jobs.filter(v => !v.reservice).length;

  return (
    <div className="screen ct">
      {err && <p className="warn-text small">{err}</p>}

      <section className="card ct-hero">
        <Ring pct={pct} met={met} />
        <div className="ct-hero-text">
          <div className="small muted">{fmtDay(data.today)} {wx(data, data.today)}</div>
          {today && today.booked > 0 ? <>
            <div className="ct-big">{met ? (net > goal ? `Goal hit! +${net - goal} bonus` : 'Goal hit!') : `${Math.max(0, Math.ceil(goal * data.rules.met_pct / 100) - net)} pts to go`}</div>
            <div className="small">{net} of {goal} pts · {doneCount} of {work} job{work === 1 ? '' : 's'} done{today.penalty > 0 ? <span className="cb-text"> · callback −{today.penalty}</span> : ''}</div>
          </> : <div className="ct-big muted">No crew work today</div>}
          {view.streak > 0 && <div className="small">🔥 {view.streak} day{view.streak === 1 ? '' : 's'} in a row at goal</div>}
        </div>
      </section>

      {today && today.light && !met && today.booked > 0 && (
        <div className="light-banner">
          {today.asked ? <span>✅ You asked for more work. Finish it all and today counts toward your streak.</span> : <>
            <span>Only {today.booked} of {goal} pts booked today. Ask for more and today counts toward your streak.</span>
            <button className="primary" onClick={() => ask(data.today)}>🙋 Ask for more work</button>
          </>}
        </div>
      )}

      {view.race && (
        <section className="card ct-race">
          <div><b>{view.race.medal} {view.race.place} this week.</b> {view.race.text}</div>
          <div className={`small ${view.week.clean ? 'ok-text' : 'cb-text'}`}>{view.week.clean ? '🧹 Clean week so far: no callbacks.'
            : `⚠️ ${view.week.callbacks} callback${view.week.callbacks === 1 ? '' : 's'} this week: −${view.week.lost} pts.`}</div>
        </section>
      )}

      {list && (list.totals.length > 0 || list.check.length > 0) && (
        <details className="card ct-load" open={jobs.every(v => v.status === 0 && !v.check)}>
          <summary><b>🚚 Load the truck</b> <span className="small muted">{list.totals.filter(t => loaded[t.material]).length} of {list.totals.length} loaded</span></summary>
          {list.totals.map(t => (
            <label key={t.material} className={`ct-load-row${loaded[t.material] ? ' on' : ''}`}>
              <input type="checkbox" checked={!!loaded[t.material]} onChange={() => tick(t.material)} />
              <span><b>{t.order} {t.unit}</b> {t.material}{t.order !== t.need ? <span className="small muted"> (need {fmtNeed(t.need)})</span> : ''}</span>
            </label>
          ))}
          {list.check.length > 0 && <div className="small ct-check">📏 Measure on site: {list.check.map(c => `${c.item} (${c.customer})`).join(' · ')}</div>}
          <div className="small muted">{list.draft ? 'Draft amounts from each job\'s items. Check the job sheet. ' : ''}Only jobs that start today.</div>
        </details>
      )}

      {jobs.length > 0 && <h3>Today's jobs</h3>}
      {jobs.map((v, i) => more === v.id
        ? <div key={v.id} className="ct-more">
            <VisitCard v={v} d={data} t={time} open onOpen={() => setMore(null)} onSave={save} />
            <button className="link small" onClick={() => setMore(null)}>← Back</button>
          </div>
        : <JobCard key={v.id} n={i + 1} v={v} d={data} t={time} onSave={save} onMore={() => setMore(v.id)} />)}

      {view.tomorrow && (
        <section className="card ct-next small">
          <b>{view.tomorrow.day === addDay(data.today, 1) ? 'Tomorrow' : fmtDay(view.tomorrow.day)}:</b> {(n => `${n} job${n === 1 ? '' : 's'}`)(todayJobs(view.tomorrow).filter(v => !v.reservice).length)}
          {' '}· {view.tomorrow.booked} pts booked {wx(data, view.tomorrow.day)}
          {view.tomorrow.light && !view.tomorrow.asked && <button className="chip ask-chip" onClick={() => ask(view.tomorrow!.day)}>🙋 Ask for more</button>}
        </section>
      )}

      <button className="ct-full" onClick={onFull}>📊 Full scoreboard: standings, callbacks, badges, truck time</button>
    </div>
  );
}

/** One big job card: when, who, where (tap to navigate), what we're doing, and one big Done. */
function JobCard({ n, v, d, t, onSave, onMore }: {
  n: number; v: Visit; d: GameData; t: TimeData | null; onSave: (v: Visit, r: CheckResult | null, did?: string[]) => void; onMore: () => void;
}) {
  const fr = v.status === 1;
  const res = v.check?.result ?? (fr ? 'done' : undefined);
  const done = res === 'done';
  if (v.reservice) return (
    <section className={`card ct-job ${v.charged ? 'cb' : 'cb-free'}`}>
      <div className="ct-job-top"><span className="ct-n">{n}</span><b>{fmtTime(v.start)}</b><span className={v.charged ? 'cb-text' : 'muted'}>{v.charged ? `🔁 Callback on your work (−${d.rules.callback_penalty})` : '🔁 Return visit, no points'}</span></div>
      <div className="ct-cust">{v.customer}</div>
      {v.address && <a className="ct-nav" href={navLink(v.address)} target="_blank" rel="noreferrer">🧭 {v.address}</a>}
      <div className="small">{v.charged ? 'Fix it right the first time back.' : 'Not counted against you.'}</div>
    </section>
  );
  const pts = v.points > 0 ? v.points : 0;
  const clock = t && pts > 0 ? clockLine(t.onsite[v.id], expectedHours(pts, t.rules), done) : null;
  const lines = (v.lines ?? []).filter(l => l !== v.type || (v.lines ?? []).length > 1);
  return (
    <section className={`card ct-job${done ? ' done' : res === 'partial' ? ' part' : res === 'blocked' ? ' blocked' : ''}`}>
      <div className="ct-job-top">
        <span className="ct-n">{done ? '✓' : n}</span><b>{fmtTime(v.start)}</b>
        <span className="ct-pts">{pts ? `${pts} pt${pts === 1 ? '' : 's'}` : <span className="muted small">no points</span>}</span>
      </div>
      <div className="ct-cust">{v.customer}{v.job_days && v.job_days > 1 ? <span className="small muted"> · day {v.day_n} of {v.job_days}</span> : ''}</div>
      {v.address && <a className="ct-nav" href={navLink(v.address)} target="_blank" rel="noreferrer">🧭 {v.address}</a>}
      {lines.length > 0 && <ul className="ct-lines">{lines.map(l => <li key={l}>{l}</li>)}</ul>}
      {clock && <div className={`small ct-clock ${clock.tone}`}>{clock.text}</div>}
      <div className="ct-actions">
        <button className={`ct-done${done ? ' on' : ''}`} disabled={fr && !v.check}
          onClick={() => onSave(v, done ? null : 'done', done ? [] : (v.last_day ? v.lines ?? [] : []))}>
          {fr && !v.check ? '✓ Done in FieldRoutes' : done ? '✓ Done' : 'Done'}
        </button>
        {<button className="link small" onClick={onMore}>{res === 'partial' ? '½ Part done (change)' : res === 'blocked' ? "Couldn't (change)" : 'Not all done?'}</button>}
      </div>
    </section>
  );
}
