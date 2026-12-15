import { useCallback, useEffect, useMemo, useState } from 'react';
import { askForWork, checkOff, crewDays, leaderboard, loadGame, onTime, smsLink, streaks, weekStart, type CheckResult, type GameData, type Visit } from '../lib/crewGame';
import { busiestTruck, fmtMin, jobByHour, loadTime, siteBar, weekSite, type TimeData } from '../lib/crewTime';
import { cleanWeek, clockToday, todayJobs, weekRace } from '../lib/crewToday';
import CrewJobCard from './CrewJobCard';
import { loadPhotos, photoState, type PhotoData } from '../lib/crewPhotos';
import { VisitCard } from './CrewGameScreen';
import CrewMaterials from '../components/CrewMaterials';
import { loadLogged, type LoggedMap, type VisitMaterials } from '../lib/crewMaterials';

const fmtTime = (t?: string) => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}`; };
const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
const hm = (m: number) => { m = Math.abs(m); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`; };
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const short = (v: Visit) => (v.customer ?? '').replace(/^\d{5} /, ''); // FieldRoutes names some jobs "23503 Khatri"

/**
 * Crew lead scoreboard (Nathan 2026-12-15, layout C): nothing to tap. FieldRoutes completions and truck GPS fill it in, so
 * leads never work in two systems; they see points, where they stand this week, their streak and today's jobs.
 * Tapping a job opens its card (layout A, Nathan 2026-12-15): address to navigate, the job's items, the clock, and an
 * optional Done.
 */
export default function CrewScoreboard({ onFull, crew, preview, previewTime, previewPhotos, previewMaterials }: { onFull: () => void; crew?: string; preview?: GameData; previewTime?: TimeData; previewPhotos?: PhotoData; previewMaterials?: { logged: LoggedMap; sheet?: VisitMaterials } }) {
  const [data, setData] = useState<GameData | null>(preview ?? null);
  const [time, setTime] = useState<TimeData | null>(previewTime ?? null);
  const [photos, setPhotos] = useState<PhotoData | null>(previewPhotos ?? null); // CompanyCam check; the page works without it
  const [mats, setMats] = useState<LoggedMap>(previewMaterials?.logged ?? {}); // visits with materials logged (item count)
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const load = useCallback(() => {
    if (preview) return;
    loadGame(crew).then(d => { setData(d); loadTime(d.crew).then(setTime).catch(() => setTime(null)); loadPhotos(crew).then(setPhotos).catch(() => setPhotos(null));
      loadLogged(addDays(d.today, -7), d.today, crew).then(setMats).catch(() => setMats({})); }).catch(e => setErr((e as Error).message));
  }, [preview, crew]);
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
          : <CrewJobCard n={i + 1} v={job} d={data} t={time} onSave={save} onMore={() => setMore(true)} photos={job.reservice ? undefined : photos?.jobs[job.id]} />}
        {!more && !job.reservice && job.day <= data.today && (
          <section className="card cm-card">
            <CrewMaterials key={job.id} appointmentId={job.id} logged={mats[job.id]} preview={previewMaterials?.sheet}
              onSaved={n => setMats(m => ({ ...m, [job.id]: n }))} />
          </section>)}
        {rest.length > 0 && <div className="sb-then small"><b>Then:</b> {rest.map(v => (
          <button key={v.id} className="link" onClick={() => go(v.id)}>{fmtTime(v.start)} {short(v)}</button>))}</div>}
      </div>
    );
  }

  // Before/after photos (CompanyCam): a camera mark on each row, and how many finished jobs have both.
  const ps = (v: Visit) => (v.reservice ? null : photoState(photos?.jobs[v.id], isDone(v)));
  const camBadge = (v: Visit) => { const x = ps(v); if (!x) return null;
    return <span className={`sb-cam ${x.after ? 'ok' : isDone(v) ? 'miss' : ''}`} title={x.text}>📷{x.after ? '✓' : x.before ? '½' : ''}</span>; };
  const finished = done.filter(v => photos?.jobs[v.id]);
  const withBoth = finished.filter(v => ps(v)?.after).length;
  const photoLine = photos && finished.length ? { all: withBoth === finished.length,
    text: withBoth === finished.length ? `📷 Before & after photos on all ${finished.length} finished job${finished.length === 1 ? '' : 's'}` : `📷 ${finished.length - withBoth} finished job${finished.length - withBoth === 1 ? '' : 's'} still need${finished.length - withBoth === 1 ? 's' : ''} before & after photos` } : null;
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
      {today && today.booked > 0 && (
        <div className="sb-possible">🎯 <b>{today.booked} pts possible today</b>{today.booked > goal ? ` · +${today.booked - goal} bonus` : ''}</div>
      )}
      {jobs.length > 0 && <div className="small muted sb-center">{done.length} of {jobs.length} job{jobs.length === 1 ? '' : 's'} done in FieldRoutes</div>}

      {today && today.light && !met && today.booked > 0 && (
        <div className="light-banner">{today.asked ? <span>✅ You asked for more work. Finish it all and today counts toward your streak.</span> : <>
          <span>Only {today.booked} of {goal} pts booked today.</span>
          <button className="primary" onClick={() => ask(data.today)}>🙋 Ask for more work</button></>}
        </div>
      )}

      {view.race && <div className="sb-race"><b>{view.race.medal} {view.race.place} this week.</b> {view.race.text}<br />
        <span className={`small ${view.week.clean ? 'ok-text' : 'cb-text'}`}>{view.week.clean ? '🧹 Clean week: no callbacks' : `⚠️ ${view.week.callbacks} callback${view.week.callbacks === 1 ? '' : 's'} this week: −${view.week.lost} pts`}</span></div>}

      {time && <OnSiteBar t={time} today={data.today} />}

      <div className="sb-stats">
        <div className="sb-stat"><b>🔥 {view.streak}</b><span className="small">day streak</span></div>
        <div className="sb-stat"><b>⏰ {view.ontime ? signed(view.ontime.score) : '–'}</b><span className="small">{view.ontime && view.ontime.day === data.today ? 'on time today' : 'on time last day'}</span></div>
        <div className="sb-stat"><b className={clock != null && clock < 0 ? 'warn-text' : ''}>🏁 {clock == null ? '–' : hm(clock)}</b><span className="small">{clock == null || clock >= 0 ? 'beat the clock' : 'over the clock'}</span></div>
      </div>

      {view.all.length > 0 && <section className="card sb-jobs">
        {[...done, ...left, ...view.all.filter(v => v.reservice)].map(v => (
          <button key={v.id} className={`sb-row${isDone(v) ? '' : ' muted'}`} onClick={() => go(v.id)}>
            <span>{isDone(v) ? `✓ ${short(v)}` : `${fmtTime(v.start)} ${short(v)}`}{v.reservice ? <span className={v.charged ? 'cb-text' : 'muted'}> · {v.charged ? 'callback' : 'return visit'}</span> : ''}</span>
            <span className={isDone(v) ? 'ok-text' : ''}>{camBadge(v)}{!v.reservice && v.id in mats ? <span className="sb-cam ok" title="Materials logged">🧱✓</span> : null}{isDone(v) ? 'Done' : v.points > 0 ? `${v.points} pts` : ''} ›</span>
          </button>))}
      </section>}
      {photoLine && <div className={`small sb-center ${photoLine.all ? 'ok-text' : 'warn-text'}`}>{photoLine.text}</div>}
      {view.all.length > 0 && <div className="small muted sb-center">Tap a job for the address, the work, the clock, photos and materials used.</div>}

      <button className="ct-full" onClick={onFull}>📊 Full scoreboard</button>
    </div>
  );
}

/** Time on job sites (Nathan 2026-12-15, picked "big number + bar vs goal"): hours on site in big type, a bar filling
 *  toward the daily goal (the same hours-per-100-points behind the job clock), and a mark at the crew's 7-day average. */
function OnSiteBar({ t, today }: { t: TimeData; today: string }) {
  const [open, setOpen] = useState(false);
  const b = siteBar(t, today);
  if (!b) return null;
  const max = Math.max(b.goal, b.job, b.avg ?? 0), at = (m: number) => `${Math.min(100, (m / max) * 100)}%`;
  const left = b.goal - b.job;
  return (
    <section className="card sb-site" role="button" onClick={() => setOpen(!open)}>
      <div className="row-between"><span className="sb-label time">🚚 Time on job sites {b.isToday ? 'today' : 'last workday'}</span>
        <span className="small muted">{open ? 'Less ▴' : 'Hour by hour ▾'}</span></div>
      <div className="sb-site-num"><b>{fmtMin(b.job)}</b> <span className="small muted">of {fmtMin(b.goal)} goal</span></div>
      <div className="sb-site-bar" role="img" aria-label={`${fmtMin(b.job)} of a ${fmtMin(b.goal)} goal`}>
        <i style={{ width: at(b.job) }} className={b.job >= b.goal ? 'met' : ''} />
        <span className="sb-goal" style={{ left: at(b.goal) }}><em>goal</em></span>
        {b.avg != null && <span className="sb-avg" style={{ left: at(b.avg) }}><em>your avg</em></span>}
      </div>
      <div className="small muted">{left > 0 ? `${fmtMin(left)} to go` : `Goal hit, +${fmtMin(-left)}`} · driving {fmtMin(b.driving)}{b.isToday ? ' today' : ''}</div>
      {open && <SiteDetail t={t} day={b.day} today={today} goal={b.goal} />}
    </section>
  );
}

/** Tapped open (Nathan 2026-12-15): on a job hour by hour, and this week day by day. */
function SiteDetail({ t, day, today, goal }: { t: TimeData; day: string; today: string; goal: number }) {
  const hours = jobByHour(busiestTruck(t, day));
  const nowH = day === today ? new Date().getHours() : 24;
  const week = weekSite(t, weekStart(today));
  const hr = (h: number) => `${((h + 11) % 12) + 1}`;
  return (
    <div className="sb-detail" onClick={e => e.stopPropagation()}>
      <div className="small"><b>On a job, hour by hour</b></div>
      <div className="sb-hours">{hours.map(h => (
        <div key={h.hour} className={`sb-hour${h.hour > nowH ? ' later' : ''}`} title={`${hr(h.hour)}:00: ${Math.round(h.minutes)} min on a job`}>
          <b style={{ height: `${Math.min(100, (h.minutes / 60) * 100)}%` }} /></div>))}</div>
      <div className="sb-hour-labels">{hours.map(h => <span key={h.hour}>{hr(h.hour)}</span>)}</div>
      <div className="small" style={{ marginTop: 14 }}><b>This week</b> <span className="muted">(green line = {fmtMin(goal)} goal)</span></div>
      <div className="sb-week">{week.map(w => (
        <div key={w.day} className={`sb-wday${w.day === day ? ' on' : ''}`}>
          <div className="sb-wbar"><i className="sb-wgoal" />{w.minutes != null && <b style={{ height: `${Math.min(100, (w.minutes / (goal * 1.25)) * 100)}%` }} className={w.minutes >= goal ? 'met' : ''} />}</div>
          <span>{new Date(`${w.day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })}</span>
          <b className="small">{w.minutes == null ? '–' : fmtMin(w.minutes)}</b>
        </div>))}</div>
    </div>
  );
}
