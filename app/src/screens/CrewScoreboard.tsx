import { useCallback, useEffect, useMemo, useState } from 'react';
import { askForWork, checkOff, crewDays, leaderboard, loadGame, onTime, smsLink, streaks, weekStart, type CheckResult, type GameData, type Visit } from '../lib/crewGame';
import { driving, fmtMin, loadTime, onSiteByCrew, pctOnSite, sum, workdays, type TimeData } from '../lib/crewTime';
import { cleanWeek, clockToday, todayJobs, weekRace } from '../lib/crewToday';
import CrewJobCard from './CrewJobCard';
import { VisitCard } from './CrewGameScreen';

const fmtTime = (t?: string) => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}`; };
const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
const hm = (m: number) => { m = Math.abs(m); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`; };
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
const short = (v: Visit) => (v.customer ?? '').replace(/^\d{5} /, ''); // FieldRoutes names some jobs "23503 Khatri"

/**
 * Crew lead scoreboard (Nathan 2026-12-15, layout C): nothing to tap. FieldRoutes completions and truck GPS fill it in, so
 * leads never work in two systems; they see points, where they stand this week, their streak and today's jobs.
 * Tapping a job opens its card (layout A, Nathan 2026-12-15): address to navigate, the job's items, the clock, and an
 * optional Done.
 */
export default function CrewScoreboard({ onFull, preview, previewTime }: { onFull: () => void; preview?: GameData; previewTime?: TimeData }) {
  const [data, setData] = useState<GameData | null>(preview ?? null);
  const [time, setTime] = useState<TimeData | null>(previewTime ?? null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const load = useCallback(() => {
    if (preview) return;
    loadGame().then(d => { setData(d); loadTime(d.crew).then(setTime).catch(() => setTime(null)); }).catch(e => setErr((e as Error).message));
  }, [preview]);
  useEffect(() => { load(); }, [load]);

  const ask = (day: string) => {
    if (!data) return;
    if (data.rules.office_text) window.location.href = smsLink(data.rules.office_text, `${data.crew} has room today. Any work we can pick up?`);
    setData({ ...data, asks: [...(data.asks ?? []), { day, crew: data.crew, at: new Date().toISOString() }] });
    if (!preview) askForWork(day).catch(e => setErr(`Text opened, but the ask wasn't logged: ${(e as Error).message}`));
  };

  const save = async (v: Visit, result: CheckResult | null, did: string[] = [], reason?: string, note?: string) => {
    if (!data) return;
    setData({ ...data, visits: data.visits.map(x => x.id === v.id ? { ...x, check: result ? { result, did, reason, note } : undefined } : x) });
    if (preview) return;
    try { await checkOff(v.id, result, did, reason, note); }
    catch (e) { setErr(navigator.onLine ? `Not saved: ${(e as Error).message}` : "You're offline. Tap it again when you have signal."); load(); }
  };

  const view = useMemo(() => {
    if (!data) return null;
    const days = crewDays(data, data.crew);
    const today = days.find(x => x.day === data.today);
    const all = todayJobs(today), jobs = all.filter(v => !v.reservice);
    const ot = onTime(data, data.crew);
    return { today, all, jobs, streak: streaks(days).current, race: weekRace(leaderboard(data), data.crew),
      week: cleanWeek(days, weekStart(data.today), data.today), ontime: ot[ot.length - 1] };
  }, [data]);

  if (err && !data) return <div className="screen"><p className="warn-text">{err}</p></div>;
  if (!data || !view) return <div className="screen"><p className="muted">Loading your crew…</p></div>;
  const { today, jobs } = view;
  const goal = today?.goal ?? data.rules.day_points ?? 100, net = today?.net ?? 0;
  const met = net >= goal * data.rules.met_pct / 100;
  const isDone = (v: Visit) => v.status === 1 || v.check?.result === 'done';
  const done = jobs.filter(isDone), left = jobs.filter(v => !isDone(v));
  const clock = time ? clockToday(jobs, time.onsite, time.rules.day_onsite_hours, isDone) : null;
  const go = (id: string | null) => { setOpen(id); setMore(false); window.scrollTo(0, 0); };

  // One job, layout A: its card, then what's next.
  const job = open ? view.all.find(v => v.id === open) : undefined;
  if (job) {
    const i = view.all.indexOf(job), rest = view.all.slice(i + 1).filter(v => !isDone(v));
    return (
      <div className="screen sb">
        <button className="link sb-back" onClick={() => go(null)}>← Scoreboard</button>
        {err && <p className="warn-text small">{err}</p>}
        <div className="small muted sb-of">Job {i + 1} of {view.all.length}</div>
        {more ? <><VisitCard v={job} d={data} t={time} open onOpen={() => setMore(false)} onSave={save} />
          <button className="link small" onClick={() => setMore(false)}>← Back to the job</button></>
          : <CrewJobCard n={i + 1} v={job} d={data} t={time} onSave={save} onMore={() => setMore(true)} />}
        {rest.length > 0 && <div className="sb-then small"><b>Then:</b> {rest.map(v => (
          <button key={v.id} className="link" onClick={() => go(v.id)}>{fmtTime(v.start)} {short(v)}</button>))}</div>}
      </div>
    );
  }

  const r = 34, c = 2 * Math.PI * r, p = Math.min(1, goal ? Math.max(0, net / goal) : 0);

  return (
    <div className="screen sb">
      {err && <p className="warn-text small">{err}</p>}
      <div className="small muted sb-date">{fmtDay(data.today)}</div>
      <div className="sb-label pts">⭐ Points today</div>
      <svg className="sb-ring" viewBox="0 0 84 84" aria-label={`${net} of ${goal} points`}>
        <circle cx="42" cy="42" r={r} fill="none" stroke="#eceef1" strokeWidth="10" />
        <circle cx="42" cy="42" r={r} fill="none" stroke={met ? '#16a34a' : '#7ab929'} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${c * p} ${c}`} transform="rotate(-90 42 42)" />
        <text x="42" y="45" textAnchor="middle" fontSize="19" fontWeight="800" fill="#1f2328">{net}</text>
        <text x="42" y="56" textAnchor="middle" fontSize="7" fill="#5b6470">of {goal} pts</text>
      </svg>
      <div className="sb-big">{!today || today.booked === 0 ? 'No crew work today' : met ? (net > goal ? `Goal hit! +${net - goal} bonus` : 'Goal hit!') : `${Math.max(0, Math.ceil(goal * data.rules.met_pct / 100) - net)} pts to go`}</div>
      {jobs.length > 0 && <div className="small muted sb-center">{done.length} of {jobs.length} job{jobs.length === 1 ? '' : 's'} done in FieldRoutes</div>}

      {today && today.light && !met && today.booked > 0 && (
        <div className="light-banner">{today.asked ? <span>✅ You asked for more work. Finish it all and today counts toward your streak.</span> : <>
          <span>Only {today.booked} of {goal} pts booked today.</span>
          <button className="primary" onClick={() => ask(data.today)}>🙋 Ask for more work</button></>}
        </div>
      )}

      {view.race && <div className="sb-race"><b>{view.race.medal} {view.race.place} this week.</b> {view.race.text}<br />
        <span className={`small ${view.week.clean ? 'ok-text' : 'cb-text'}`}>{view.week.clean ? '🧹 Clean week: no callbacks' : `⚠️ ${view.week.callbacks} callback${view.week.callbacks === 1 ? '' : 's'} this week: −${view.week.lost} pts`}</span></div>}

      {time && <OnSiteDial t={time} crew={data.crew} today={data.today} />}

      <div className="sb-stats">
        <div className="sb-stat"><b>🔥 {view.streak}</b><span className="small">day streak</span></div>
        <div className="sb-stat"><b>⏰ {view.ontime ? signed(view.ontime.score) : '–'}</b><span className="small">{view.ontime && view.ontime.day === data.today ? 'on time today' : 'on time last day'}</span></div>
        <div className="sb-stat"><b className={clock != null && clock < 0 ? 'warn-text' : ''}>🏁 {clock == null ? '–' : hm(clock)}</b><span className="small">{clock == null || clock >= 0 ? 'beat the clock' : 'over the clock'}</span></div>
      </div>

      {view.all.length > 0 && <section className="card sb-jobs">
        {[...done, ...left, ...view.all.filter(v => v.reservice)].map(v => (
          <button key={v.id} className={`sb-row${isDone(v) ? '' : ' muted'}`} onClick={() => go(v.id)}>
            <span>{isDone(v) ? `✓ ${short(v)}` : `${fmtTime(v.start)} ${short(v)}`}{v.reservice ? <span className={v.charged ? 'cb-text' : 'muted'}> · {v.charged ? 'callback' : 'return visit'}</span> : ''}</span>
            <span className={isDone(v) ? 'ok-text' : ''}>{isDone(v) ? 'Done' : v.points > 0 ? `${v.points} pts` : ''} ›</span>
          </button>))}
      </section>}
      {view.all.length > 0 && <div className="small muted sb-center">Tap a job for the address, the work and the clock.</div>}

      <button className="ct-full" onClick={onFull}>📊 Full scoreboard</button>
    </div>
  );
}

/** Truck time on a job site (Nathan 2026-12-15: "displayed clearly, perhaps in a dial % chart"). Today's GPS (pulled
 *  hourly), else the last workday, with the last 7 days for context. */
function OnSiteDial({ t, crew, today }: { t: TimeData; crew: string; today: string }) {
  const days = workdays(t, crew);
  const d = days.find(x => x.day === today) ?? days[0];
  if (!d) return null;
  const tot = sum([d]), pct = pctOnSite(tot);
  const from = new Date(`${today}T12:00:00Z`); from.setUTCDate(from.getUTCDate() - 7);
  const wk = onSiteByCrew(t, from.toISOString().slice(0, 10), today)[crew];
  // Blue, not green: points are green, truck time is blue, so the two dials never read as the same thing (Nathan 2026-12-15).
  const r = 34, c = 2 * Math.PI * r, col = '#2563eb';
  const stopped = tot.other + tot.approved + tot.break;
  return (
    <section className="card sb-site">
      <svg viewBox="0 0 84 84" className="sb-site-dial" aria-label={`${Math.round(pct * 100)}% of truck time on a job site`}>
        <circle cx="42" cy="42" r={r} fill="none" stroke="#e3ebfb" strokeWidth="10" />
        <circle cx="42" cy="42" r={r} fill="none" stroke={col} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${c * pct} ${c}`} transform="rotate(-90 42 42)" />
        <text x="42" y="44" textAnchor="middle" fontSize="18" fontWeight="800" fill="#1e3a8a">{Math.round(pct * 100)}%</text>
        <text x="42" y="55" textAnchor="middle" fontSize="7" fill="#5b6470">on site</text>
      </svg>
      <div className="sb-site-text">
        <div className="sb-label time">🚚 Truck time on site {d.day === today ? 'today' : 'last workday'}</div>
        <div><b>{fmtMin(tot.job)}</b> on job sites of {fmtMin(tot.span)} {d.trucks > 1 ? `truck time (${d.trucks} trucks)` : 'out'}</div>
        <div className="small muted">Driving {fmtMin(driving(tot))}{stopped > 0 ? ` · stops ${fmtMin(stopped)}` : ''}</div>
        {wk != null && <div className="small muted">Last 7 days: {Math.round(wk * 100)}%</div>}
      </div>
    </section>
  );
}
