import { CrewBadge } from '../components/CrewCrest';
import CrewScoreboard from './CrewScoreboard';
import { withReviews } from '../lib/reviews';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BLOCK_REASONS, OTHER, didChoices, onTime, onTimeRule, onTimeStreak, weekStart, smsLink, askForWork, needsDetail, badges, callbackCost, callbackList, monthBoard, canCheck, checkOff, cleanStreak, credit, crewDays, leaderboard, loadGame, streaks,
  type CheckResult, type Day, type GameData, type Rules, type Visit,
} from '../lib/crewGame';
import { expectedHours, loadTime, onSiteByCrew, type TimeData } from '../lib/crewTime';
import TruckTime from './TruckTime';

const addDay = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
const fmtTime = (t?: string) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}${h < 12 ? 'a' : 'p'}`;
};
/** Weather badge from the forecast: rain chance when it's 30%+, else sun. */
const wx = (d: GameData, day: string) => {
  const w = d.weather.find(x => x.day === day);
  if (!w) return '';
  const p = w.precip_prob ?? 0;
  return (w.precip_in ?? 0) >= 0.25 || p >= 60 ? `🌧️ ${p}%` : p >= 30 ? `🌦️ ${p}%` : '☀️';
};
const STATE_LABEL: Record<Day['state'], string> = { met: 'Goal met', missed: 'Short', today: 'In progress', upcoming: 'Coming up', excused: 'Excused', off: 'No crew work', light: 'Light day (no ask)' };

/**
 * Crew lead game (Nathan 2026-12-14). Points, never dollars: 100 points = one full crew day.
 * One tap per job to check it off; skipping is fine, FieldRoutes completion or GPS time on site fills in.
 * Office/admin can pick any crew to see what that lead sees.
 */
export default function CrewGameScreen({ canPickCrew = false, preview, previewTime }: { canPickCrew?: boolean; preview?: GameData; previewTime?: TimeData }) {
  const [data, setData] = useState<GameData | null>(preview ?? null);
  const [crew, setCrew] = useState<string | undefined>(preview?.crew);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [leadView, setLeadView] = useState(false); // office: see exactly what the picked crew's lead sees
  const [period, setPeriod] = useState<'week' | 'month'>('week'); // leaderboard (Nathan 2026-12-14: week and month)
  const load = useCallback((c?: string) => {
    if (preview) return;
    setErr('');
    loadGame(c).then(d => { setData(d); setCrew(d.crew); withReviews(d).then(x => setData(cur => (cur && cur.crew === x.crew ? { ...cur, reviews: x.reviews, review_points: x.review_points } : cur))); }).catch(e => setErr((e as Error).message));
  }, [preview]);
  useEffect(() => { load(); }, [load]);
  // Truck time (GPS, Nathan 2026-12-14): loaded beside the game; if it fails the rest of the page still works.
  const [time, setTime] = useState<TimeData | null>(previewTime ?? null);
  const loadT = useCallback((c?: string) => { if (!preview) loadTime(c).then(setTime).catch(() => setTime(null)); }, [preview]);
  useEffect(() => { if (crew) loadT(crew); }, [crew, loadT]);

  const save = async (v: Visit, result: CheckResult | null, did: string[] = [], reason?: string, note?: string) => {
    if (!data) return;
    const next = { ...data, visits: data.visits.map(x => x.id === v.id ? { ...x, check: result ? { result, did, reason, note } : undefined } : x) };
    setData(next); // show it right away; the server copy follows
    if (preview) return;
    try { await checkOff(v.id, result, did, reason, note); }
    catch (e) { setErr(navigator.onLine ? `Not saved: ${(e as Error).message}` : "You're offline. Tap it again when you have signal."); load(crew); }
  };

  // Ask for more work (Nathan 2026-12-14): logs the ask (a finished light day then counts toward the streak) and opens a
  // text to the office so the lead and Lindsey still talk it through.
  // The text opens FIRST, inside the tap: iPhones block opening Messages after waiting on the server, and an ask the server
  // refuses (not a crew lead, day already full) used to stop the text from ever opening (Nathan 2026-12-14).
  const ask = (day: string) => {
    if (!data || !crew) return;
    const num = data.rules.office_text;
    const body = `${crew} has room ${day === data.today ? 'today' : fmtDay(day)}. Any work we can pick up?`;
    if (num) window.location.href = smsLink(num, body);
    setData({ ...data, asks: [...(data.asks ?? []), { day, crew, at: new Date().toISOString() }] });
    if (!preview) askForWork(day).catch(e => setErr(`Text opened, but the ask wasn't logged: ${(e as Error).message}`));
  };

  const view = useMemo(() => {
    if (!data || !crew) return null;
    const days = crewDays(data, crew);
    return {
      days, today: days.find(x => x.day === data.today), streak: streaks(days), clean: cleanStreak(days),
      upcoming: days.filter(x => x.day > data.today).slice(0, 10),
      recent: days.filter(x => x.day < data.today).slice(-15),
      openAsks: (data.asks ?? []).filter(a => a.day >= data.today).sort((a, b) => a.day.localeCompare(b.day)),
      board: leaderboard(data), mboard: monthBoard(data), badges: badges(data, crew), ontime: onTime(data, crew), cb: callbackCost(days, data.today.slice(0, 7)), cbList: callbackList(days, data.today.slice(0, 7), data.today, data.rules),
      month: days.filter(x => x.day.startsWith(data.today.slice(0, 7)) && x.day <= data.today).reduce((a, x) => a + x.net, 0),
    };
  }, [data, crew]);

  if (err && !data) return <div className="screen"><p className="warn-text">{err}</p></div>;
  if (!data || !view) return <div className="screen"><p className="muted">Loading your crew…</p></div>;
  const { today, streak, clean, rules } = { ...view, rules: data.rules };
  const pct = today?.goal ? Math.max(0, today.net / today.goal) : 0;
  // On site % (GPS loads overnight, so "this week" is empty on Monday): week = the last 7 days; month = this month, or last
  // month on the 1st.
  const onSite = !time ? {} : period === 'week' ? onSiteByCrew(time, addDay(data.today, -7), data.today)
    : (m => Object.keys(m).length ? m : onSiteByCrew(time, `${addDay(`${data.today.slice(0, 7)}-01`, -1).slice(0, 7)}-01`, data.today))(onSiteByCrew(time, `${data.today.slice(0, 7)}-01`, data.today));

  if (leadView && crew) return <>
    <button className="link small" onClick={() => setLeadView(false)}>← Back to office view</button>
    <CrewScoreboard key={crew} crew={crew} onFull={() => setLeadView(false)} />
  </>;

  return (
    <div className="screen game">
      <div className="row-between">
        <h2 className="crew-h2"><CrewBadge crew={crew} size={30} />{crew}</h2>
        {canPickCrew && <button className="small" onClick={() => setLeadView(true)}>👷 Lead view</button>}
        {canPickCrew && (
          <select value={crew} onChange={e => { setCrew(e.target.value); load(e.target.value); }} aria-label="Crew">
            {data.crews.map(c => <option key={c}>{c}</option>)}
          </select>
        )}
      </div>
      {err && <p className="warn-text small">{err}</p>}
      {canPickCrew && view.openAsks.length > 0 && (
        <section className="card ask-list">
          <h3>🙋 Crews asking for more work</h3>
          {view.openAsks.map(a => <div key={a.day + a.crew} className="small"><b>{a.crew}</b> has room {a.day === data.today ? 'today' : fmtDay(a.day)}
            <span className="muted"> · asked {new Date(a.at).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })}</span></div>)}
        </section>
      )}

      <section className="card game-hero">
        <div className="game-today">
          <Ring pct={pct} met={today?.state === 'met'} />
          <div>
            <div className="kpi-label">Today · {fmtDay(data.today)} {wx(data, data.today)}</div>
            {today && today.goal > 0 ? <>
              <div className="game-big">{today.net} <span className="muted">/ {today.goal} pts goal</span></div>
              <div className="small">{today.state === 'met' ? (today.net > today.goal ? `✅ Goal met. +${today.net - today.goal} bonus points.` : '✅ Goal met. Nice work.')
                : `${Math.max(0, Math.ceil(today.goal * rules.met_pct / 100) - today.net)} pts to goal`}
                {today.penalty > 0 && <span className="cb-text"> · callback −{today.penalty}</span>}</div>
              <div className="small muted">Booked today: {today.booked} pts{today.booked > today.goal ? ` (${Math.round(today.booked / (rules.day_points ?? 100) * 10) / 10} days of work)` : ''}</div>
            </> : <div className="game-big muted">No crew work today</div>}
          </div>
        </div>
        {today && today.light && today.state !== 'met' && today.goal > 0 && (
          <div className="light-banner">
            {today.asked ? <span>✅ You asked for more work. Finish everything booked (new jobs too) and put in a full day ({rules.ask_min_onsite_hours ?? 5}+ hours on site by GPS) and today counts toward your streak.</span> : <>
              <span>Light day: {today.booked} of {today.goal} pts booked. Ask for more work and today counts toward your streak.</span>
              <button className="primary" onClick={() => ask(data.today)}>🙋 Ask for more work</button>
              {rules.office_text && <span className="small muted">Texts the office at {fmtPhone(rules.office_text)}</span>}
            </>}
          </div>
        )}
        {(() => { const n = (today?.visits ?? []).filter(needsDetail).length; return n > 0 && <div className="detail-banner">📝 {n} job{n === 1 ? '' : 's'} still need{n === 1 ? 's' : ''} what you did.</div>; })()}
        {(() => {
          const last = view.ontime[view.ontime.length - 1];
          const wk = view.ontime.filter(o => o.day >= weekStart(data.today)).reduce((a, o) => a + o.score, 0);
          return <div className="ontime-line small">⏰ {onTimeRule(rules, fmtClock)}: {last
            ? <>last workday {fmtDay(last.day)} at <b>{fmtClock(last.arrive)}</b> <b className={last.score > 0 ? 'ok-text' : last.score < 0 ? 'cb-text' : 'muted'}>{signed(last.score)}</b></>
            : <span className="muted">no GPS arrival yet</span>} · this week <b className={wk < 0 ? 'cb-text' : ''}>{signed(wk)}</b>
            <span className="muted"> (GPS loads overnight)</span></div>;
        })()}
        <div className="game-streaks">
          <div className="streak"><span className="streak-ic">⏰</span><b>{onTimeStreak(view.ontime)}</b><span className="small">days on time in a row</span></div>
          <div className="streak"><span className="streak-ic">🔥</span><b>{streak.current}</b><span className="small">day streak · best {streak.best}</span></div>
          <div className="streak"><span className="streak-ic">🧹</span><b>{clean.days}</b><span className="small">days, no callback</span></div>
          <div className="streak"><span className="streak-ic">⭐</span><b>{view.month}</b><span className="small">pts this month</span></div>
        </div>
      </section>

      <div className="row-between stand-title"><h3>Where you stand this {period}</h3>
        <span className="row" style={{ gap: 6 }}>
          {(['week', 'month'] as const).map(p => <button key={p} className={`chip${period === p ? ' on' : ''}`} onClick={() => setPeriod(p)}>{p === 'week' ? 'Week' : 'Month'}</button>)}
        </span></div>
      <section className="card standings">
        {(() => {
          const board = period === 'week' ? view.board : view.mboard;
          const i = board.findIndex(b => b.crew === crew), me = board[i], ahead = board[i - 1], behind = board[i + 1];
          if (!me) return null;
          const place = ['1st', '2nd', '3rd', '4th', '5th'][i] ?? `#${i + 1}`;
          return <div className="stand-head">
            <span className="stand-place">{i === 0 && me.points > 0 ? '🏆' : ''} {place}</span>
            <span>{i === 0 ? (behind ? (me.points > behind.points ? <>Leading <b>{behind.crew}</b> by <b>{me.points - behind.points} pts</b>. Keep it.</> : <>Tied with <b>{behind.crew}</b>. Pull ahead.</>) : 'Out in front.')
              : <><b>{ahead.points - me.points} pts</b> behind <b>{ahead.crew}</b>. {ahead.points - me.points <= 100 ? 'One good day catches them.' : 'Go get them.'}</>}</span>
          </div>;
        })()}
        <table className="game-board">
          <thead><tr><th></th><th>Crew</th><th>Points</th><th title="Days in a row at goal">🔥</th><th title={`On-time score this ${period}`}>⏰</th><th title="Callbacks this month">CB</th><th title={period === 'week' ? 'Share of truck time on a job site, last 7 days (GPS)' : 'Share of truck time on a job site this month (GPS)'}>On site</th></tr></thead>
          <tbody>{(period === 'week' ? view.board : view.mboard).map((b, i) => (
            <tr key={b.crew} className={b.crew === crew ? 'me' : ''}>
              <td>{i + 1}</td><td>{i === 0 && b.points > 0 ? '🏆 ' : ''}{b.crew}</td><td>{b.points}{b.goal ? <span className="small muted"> · {Math.round(b.pct * 100)}%</span> : ''}</td><td>{b.streak}</td><td>{signed(b.onTime)}</td><td>{b.callbacks}</td><td>{(p => p == null ? '–' : `${Math.round(p * 100)}%`)(onSite[b.crew])}</td>
            </tr>))}
          </tbody>
        </table>
        <p className="small muted">Points this {period}, net of callbacks; % is of the {period}'s goal so far. Every crew's points are scaled to its own daily goal, so it's a fair race.{time ? ` On site = share of truck time on a job site, ${period === 'week' ? 'last 7 days' : 'this month'} (GPS).` : ''} Last {period}'s winner: {(w => w && w.prev > 0 ? `${w.crew} (${w.prev} pts)` : 'none yet')([...(period === 'week' ? view.board : view.mboard)].sort((a, b) => b.prev - a.prev)[0])}.</p>
      </section>

      {time && time.crew === crew && <>
        <h3>🚚 Where the day went</h3>
        <TruckTime t={time} canApprove={canPickCrew} onApproved={() => loadT(crew)} />
      </>}

      {today && today.visits.length > 0 && <>
        <h3>Today's jobs</h3>
        {today.visits.map(v => <VisitCard key={v.id} v={v} d={data} t={time} open={open === v.id} onOpen={() => setOpen(open === v.id ? null : v.id)} onSave={save} />)}
      </>}

      <h3>Coming up</h3>
      <section className="card game-days">
        {view.upcoming.length === 0 && <p className="muted small">Nothing booked yet.</p>}
        {view.upcoming.map(x => (
          <details key={x.day} className="game-day">
            <summary>
              <span className="gd-date">{fmtDay(x.day)} <span className="gd-wx">{wx(data, x.day)}</span></span>
              <span className="gd-bar" title="Line = the day's goal"><span style={{ width: `${Math.min(100, x.booked / 2)}%` }} className={x.booked >= (rules.day_points ?? 100) ? 'full' : ''} /><i /></span>
              <span className="gd-pts">{x.booked} pts</span>
              {x.light && (x.asked ? <span className="small gd-jobs">🙋 asked</span>
                : <button className="chip ask-chip" onClick={e => { e.preventDefault(); ask(x.day); }}>🙋 Ask</button>)}
              {!x.light && <span className="small muted gd-jobs">{(n => `${n} job${n === 1 ? '' : 's'}`)(x.visits.filter(v => v.status === 0).length)}{x.visits.some(v => v.reservice && v.charged) ? <span title="Callback booked"> ⚠️</span> : ''}</span>}
            </summary>
            {x.visits.filter(v => v.status === 0).map(v => (
              <div key={v.id} className="small gd-visit">
                {fmtTime(v.start)} {v.customer} · {v.type}{v.job_days && v.job_days > 1 ? ` · day ${v.day_n} of ${v.job_days}` : ''}
                <b className={v.reservice ? 'cb-text' : ''}>{v.reservice ? (v.charged ? ` −${rules.callback_penalty}` : ' 0') : ` +${v.points}`}</b>
              </div>
            ))}
          </details>
        ))}
        <p className="small muted">Points booked each day; the line is the 100-point goal. Light day? Tap 🙋 Ask to text the office for more work. A light day never breaks your streak, and it adds to it when you asked and finished what was booked.</p>
      </section>

      {canPickCrew ? <>
      <h3>Last 3 weeks</h3>
      <section className="card">
        <div className="game-strip">
          {view.recent.map(x => (
            <details key={x.day} className={`gs-day ${x.state}`}>
              <summary title={`${fmtDay(x.day)}: ${STATE_LABEL[x.state]}`}>
                <span className="gs-d">{fmtDay(x.day).split(' ')[1]}</span>
                <span className="gs-dot">{x.state === 'met' ? '✓' : x.state === 'missed' ? '✗' : x.state === 'excused' ? '–' : x.state === 'light' ? '○' : '·'}</span>
                {x.callbacks > 0 && <span className="gs-cb">CB</span>}
              </summary>
              <div className="small gs-detail">
                <b>{fmtDay(x.day)}</b>: {x.net} pts done, goal {x.goal} (booked {x.booked}){x.asked ? ` · 🙋 asked${x.onsiteHours != null ? `, ${x.onsiteHours} h on site` : ''}` : ''} · {STATE_LABEL[x.state]}{x.excuse ? ` (${x.excuse})` : ''}
                {x.penalty > 0 && <span className="cb-text"> · callback −{x.penalty}</span>}
                {(o => o && <div>⏰ {o.left ? <>Left {fmtClock(o.left)} · </> : null}First job {fmtClock(o.arrive)} <b className={o.score > 0 ? 'ok-text' : o.score < 0 ? 'cb-text' : 'muted'}>{signed(o.score)}</b></div>)(view.ontime.find(o => o.day === x.day))}
                {x.visits.map(v => <VisitCard key={v.id} v={v} d={data} t={time} open={open === v.id} onOpen={() => setOpen(open === v.id ? null : v.id)} onSave={save} />)}
              </div>
            </details>
          ))}
        </div>
        <p className="small muted">✓ goal met · ✗ short · ○ light day, didn't ask for work · – excused (rain, or the office excused it) · CB = callback. Light, rain and excused days don't break a streak.</p>
      </section>

      <h3>Callbacks this month</h3>
      <CallbacksCard cb={view.cb} list={view.cbList} rules={rules} />

      <h3>Badges</h3>
      <section className="game-badges">
        {view.badges.map(b => (
          <div key={b.key} className={`badge${b.earned ? ' on' : ''}`} title={b.how}>
            <span className="badge-ic">{b.icon}</span><b>{b.name}</b><span className="small">{b.how}</span>
          </div>
        ))}
      </section>

      </> : (
        <details className="card game-more">
          <summary><b>More: last 3 weeks, callbacks, badges</b></summary>
      <h3>Last 3 weeks</h3>
      <section className="card">
        <div className="game-strip">
          {view.recent.map(x => (
            <details key={x.day} className={`gs-day ${x.state}`}>
              <summary title={`${fmtDay(x.day)}: ${STATE_LABEL[x.state]}`}>
                <span className="gs-d">{fmtDay(x.day).split(' ')[1]}</span>
                <span className="gs-dot">{x.state === 'met' ? '✓' : x.state === 'missed' ? '✗' : x.state === 'excused' ? '–' : x.state === 'light' ? '○' : '·'}</span>
                {x.callbacks > 0 && <span className="gs-cb">CB</span>}
              </summary>
              <div className="small gs-detail">
                <b>{fmtDay(x.day)}</b>: {x.net} pts done, goal {x.goal} (booked {x.booked}){x.asked ? ` · 🙋 asked${x.onsiteHours != null ? `, ${x.onsiteHours} h on site` : ''}` : ''} · {STATE_LABEL[x.state]}{x.excuse ? ` (${x.excuse})` : ''}
                {x.penalty > 0 && <span className="cb-text"> · callback −{x.penalty}</span>}
                {(o => o && <div>⏰ {o.left ? <>Left {fmtClock(o.left)} · </> : null}First job {fmtClock(o.arrive)} <b className={o.score > 0 ? 'ok-text' : o.score < 0 ? 'cb-text' : 'muted'}>{signed(o.score)}</b></div>)(view.ontime.find(o => o.day === x.day))}
                {x.visits.map(v => <VisitCard key={v.id} v={v} d={data} t={time} open={open === v.id} onOpen={() => setOpen(open === v.id ? null : v.id)} onSave={save} />)}
              </div>
            </details>
          ))}
        </div>
        <p className="small muted">✓ goal met · ✗ short · ○ light day, didn't ask for work · – excused (rain, or the office excused it) · CB = callback. Light, rain and excused days don't break a streak.</p>
      </section>

      <h3>Callbacks this month</h3>
      <CallbacksCard cb={view.cb} list={view.cbList} rules={rules} />

      <h3>Badges</h3>
      <section className="game-badges">
        {view.badges.map(b => (
          <div key={b.key} className={`badge${b.earned ? ' on' : ''}`} title={b.how}>
            <span className="badge-ic">{b.icon}</span><b>{b.name}</b><span className="small">{b.how}</span>
          </div>
        ))}
      </section>

        </details>
      )}
      <details className="card game-how">
        <summary><b>How points work</b></summary>
        <ul className="small">
          <li>Every job on your schedule is worth points. Your daily goal is 100 points, set for your crew by the office. Multi-day jobs are split across their days.</li>
          <li>Booked is everything on your schedule. Some days you're booked for more than 100: hit 100 to keep your streak, and the rest is bonus for the leaderboard.</li>
          <li>Light day (under 100 booked)? Tap 🙋 Ask for more work. It texts the office. If you asked, finish everything booked (including new work) and GPS shows {rules.ask_min_onsite_hours ?? 5}+ hours on site, the day counts. Asking and not finishing the new work is a miss. If you didn't ask, it doesn't break your streak, but it doesn't add to it either.</li>
          <li>Complete the job in FieldRoutes like always and write what you did in the notes: the points, the job's items and your notes show up here on their own. If FieldRoutes isn't updated, GPS showing the truck there {rules.gps_min_minutes}+ minutes still counts it.</li>
          <li>Want to add detail? Tap a job: <b>Done</b>, <b>½ Part done</b> (earns half) or <b>Couldn't</b>, then tap the job's items you finished (or + Other for work not on the proposal). Handy on multi-day jobs to show what got done each day. Customer, weather and missing-materials "couldn't" jobs come out of your goal.</li>
          <li>A job rescheduled in FieldRoutes comes out of that day's goal.</li>
          <li>⏰ On time: {onTimeRule(rules, fmtClock).replace(/^\w/, ch => ch.toLowerCase())}. {rules.leave_by ? <>Each one met is +{(rules.ontime_points ?? 10) / 2} and each one missed is −{(rules.ontime_points ?? 10) / 2}, so both met is +{rules.ontime_points ?? 10}.</> : <>On time is +{rules.ontime_points ?? 10}; late is −{rules.ontime_points ?? 10}.</>} It's scored by the truck's GPS and kept separate from points.</li>
          <li>Hit {rules.met_pct}% of the goal to keep your streak. Days with no crew work, rain days and days the office excuses don't break it.</li>
          <li>A workmanship callback costs the crew that did the original job {rules.callback_penalty} points, on the day someone goes back to fix it, however long ago the job was. Fixing another crew's work costs you nothing. Tap Callbacks to see each one and why.</li>
        </ul>
      </details>
    </div>
  );
}

const fmtPhone = (n: string) => { const d = n.replace(/\D/g, '').slice(-10); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : n; };
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
const fmtClock = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}${h < 12 ? 'a' : 'p'}`; };

export function Ring({ pct, met }: { pct: number; met: boolean }) {
  const r = 34, c = 2 * Math.PI * r, p = Math.min(1, pct);
  return (
    <svg className="ring" viewBox="0 0 84 84" width="84" height="84" aria-hidden="true">
      <circle cx="42" cy="42" r={r} fill="none" stroke="#eceef1" strokeWidth="10" />
      <circle cx="42" cy="42" r={r} fill="none" stroke={met ? '#16a34a' : '#7ab929'} strokeWidth="10" strokeLinecap="round"
        strokeDasharray={`${c * p} ${c}`} transform="rotate(-90 42 42)" />
      <text x="42" y="48" textAnchor="middle" fontSize="18" fontWeight="700" fill="#1f2328">{Math.round(pct * 100)}%</text>
    </svg>
  );
}

/** Whose callback this is, in plain words (callbacks are charged to the crew that did the original job, Nathan 2026-12-14). */
function cbWho(v: Visit): string {
  const orig = v.orig_day ? ` (original job ${fmtDay(v.orig_day)})` : '';
  if (v.owed_from) return `On your earlier work${orig}. ${v.owed_from} was sent to fix it${v.charged ? '' : '; not counted against you'}.`;
  if (v.fix_for) return `Fixing ${v.fix_for}'s earlier work${orig}. Not counted against you, and +5 team player points once it's done.`;
  return v.charged ? `Your earlier work${orig}.` : `Not counted against you${orig}.`;
}

/** Callbacks this month, tappable (Nathan 2026-12-14): each one with where, when, the original job, why, and points lost. */
export function CallbacksCard({ cb, list, rules }: {
  cb: { visits: number; charged: number; lost: number; hours: number };
  list: { v: Visit; lost: number }[]; rules: Rules;
}) {
  return (
    <section className={`card ${cb.charged ? 'cb-card' : ''}`}>
      {list.length === 0 ? <p>🧹 No callbacks this month. Keep it that way.</p> : (
        <details className="cb-list">
          <summary>
            <b>{list.length}</b> callback{list.length === 1 ? '' : 's'}{cb.hours ? `, ${cb.hours} crew hours on site` : ''}.
            {cb.charged > 0 && <> <b className="cb-text">{cb.charged} counted against you: −{cb.lost} pts</b> (about {Math.round(cb.lost / 10) / 10} of a crew day).</>}
            <span className="small muted"> Tap to see each one.</span>
          </summary>
          {list.map(({ v, lost }) => (
            <div key={v.id} className={`cb-item${lost ? ' charged' : ''}`}>
              <div className="row-between"><b>{fmtDay(v.day)} · {v.customer}</b>
                <b className={lost ? 'cb-text' : 'muted'}>{lost ? `−${lost} pts` : 'not counted'}</b></div>
              {v.address && <div className="small">{v.address}</div>}
              <div className="small">{cbWho(v)}</div>
              <div className="small"><b>Why:</b> {v.cause ?? v.type ?? 'Callback'}{v.cause_note ? ` · ${v.cause_note}` : ''}</div>
              {v.notes && <div className="small fr-notes">{v.notes}</div>}
            </div>
          ))}
        </details>
      )}
      <details className="small cb-what">
        <summary>What counts as a callback?</summary>
        <p>A callback is going back to a job your crew already finished, at no charge, because something wasn't right or wasn't finished.
          For example: vapor barrier pulled loose, a dehumidifier not draining, a missed area, debris left behind, or a customer complaint about the work.</p>
        <p>It's charged to the crew that did the original job, no matter how long ago, not the crew sent to fix it. Each one costs {rules.callback_penalty} pts
          (FieldRoutes "Reservice - Service Quality Assurance", or the office tags it Workmanship).</p>
        <p>Not yours: storm or ground water, damage by the customer or another trade, a planned follow-up or warranty check
          ("Reservice - External Factors"). Those cost nothing.</p>
      </details>
    </section>
  );
}

export function VisitCard({ v, d, t, open, onOpen, onSave }: {
  v: Visit; d: GameData; t?: TimeData | null; open: boolean; onOpen: () => void;
  onSave: (v: Visit, r: CheckResult | null, did?: string[], reason?: string, note?: string) => void;
}) {
  const c = credit(v, d.today, d.rules);
  // FieldRoutes first, app taps optional (Nathan 2026-12-14): a job completed in FieldRoutes shows as Done, with every item
  // ticked on its last day. The lead can tap to add detail (which items got done today, half done, couldn't) or fix it.
  const can = canCheck(v.day, d.today, d.rules.checkoff_days_back) && (v.status === 0 || v.status === 1);
  const [note, setNote] = useState(v.check?.note ?? '');
  const fr = !v.check && v.status === 1; // nothing tapped in the app; FieldRoutes says complete
  const res = v.check?.result ?? (fr ? 'done' : undefined);
  if (v.status !== 0 && v.status !== 1) return (
    <section className="card visit gone"><div className="small muted">{fmtTime(v.start)} {v.customer} · {v.type} · {v.resched ? 'rescheduled in FieldRoutes' : 'cancelled'}, not counted</div></section>
  );
  if (v.reservice) return (
    <section className={`card visit ${v.charged ? 'callback' : 'callback-free'}`}>
      <div className="row-between"><b>{v.owed_from ? '' : `${fmtTime(v.start)} `}{v.customer}</b><b className={v.charged ? 'cb-text' : 'muted'}>{c.penalty ? `−${c.penalty}` : v.charged ? `−${d.rules.callback_penalty} if it happens` : '0 pts'}</b></div>
      <div className="small">{v.address}</div>
      <div className="small">🔁 Callback · {v.type}{v.cause ? ` · cause: ${v.cause}` : ''}</div>
      <div className="small">{cbWho(v)}</div>
    </section>
  );
  const did = v.check?.did ?? (fr && v.last_day ? v.lines ?? [] : []);
  const missing = needsDetail(v);
  const optional = v.status === 1;
  return (
    <section className={`card visit${res === 'done' || c.source ? ' done' : ''}${missing ? ' needs' : ''}`}>
      <div className="row-between" onClick={onOpen} role="button">
        <b>{fmtTime(v.start)} {v.customer}</b>
        <b className="pts">{v.points === 0 ? <span className="muted small">no points</span> : c.points ? `+${c.points} pts` : `${v.points} pts`}</b>
      </div>
      <div className="small">{v.address}</div>
      <div className="small muted">{v.type}{v.job_days && v.job_days > 1 ? ` · day ${v.day_n} of ${v.job_days}` : ''}
        {c.source && c.source !== 'you' ? ` · counted from ${c.source}` : ''}{!t && v.gps ? ` · ${Math.round(v.gps / 6) / 10} h on site` : ''}</div>
      {t && v.points > 0 && v.day < d.today && (m => m != null && (e => (
        <div className={`small${m / 60 > e * 1.25 ? ' warn-text' : ''}`}>⏱ On site {Math.round(m / 6) / 10} h · expected {e} h{m / 60 > e * 1.25 ? ' (over)' : m / 60 < e * 0.8 ? ' (quick)' : ''}</div>
      ))(expectedHours(v.points, t.rules)))(t.onsite[v.id])}
      <div className={`small fr-status${v.status === 1 ? ' ok-text' : ''}`}>
        {v.status === 1 ? '✓ Completed in FieldRoutes' : v.day <= d.today ? 'Not completed in FieldRoutes yet' : 'Booked'}</div>
      {!(can && open) && !!v.lines?.length && !(v.lines.length === 1 && v.lines[0] === v.type) && (
        <ul className="job-lines small">
          {v.lines.map(l => <li key={l} className={did.includes(l) ? 'did' : ''}>{did.includes(l) ? '✓ ' : '• '}{l}</li>)}
          {fr && !v.last_day && <li className="muted">Items tick when the job's last day is completed, or tap the job to mark what you did today.</li>}
        </ul>
      )}
      {v.notes && <div className="small fr-notes">📝 {v.notes}</div>}
      {can && (
        <div className="chips check-row">
          <button className={`chip big${res === 'done' ? ' on' : ''}`} onClick={() => { onSave(v, v.check?.result === 'done' ? null : 'done', did, undefined, note); if (v.check?.result !== 'done' && !open) onOpen(); }}>✓ Done</button>
          <button className={`chip big${res === 'partial' ? ' on' : ''}`} onClick={() => { onSave(v, res === 'partial' ? null : 'partial', did, undefined, note); if (!open) onOpen(); }}>½ Part done</button>
          <button className={`chip big no${res === 'blocked' ? ' on' : ''}`} onClick={() => { if (res === 'blocked') onSave(v, null); else if (!open) onOpen(); }}>✗ Couldn't</button>
          {!open && missing && <button className="link small needs-text" onClick={onOpen}>📝 Tap what you did</button>}
        </div>
      )}
      {can && open && (
        <div className="visit-more">
          {res !== 'blocked' && <>
            <div className={`small ${missing ? 'needs-text' : 'muted'}`}>
              {res === 'partial' ? 'Which items did you finish?' : 'What did you do?'} {optional ? '(optional, tap each item)' : res ? '(required, tap each item)' : '(tap Done or Part done first)'}</div>
            {fr && <div className="small muted">Filled in from FieldRoutes. Tap to change it.</div>}
            <div className="chips did-lines">
              {didChoices(v).map(k => <button key={k} className={`chip${k === OTHER ? ' other' : ''}${did.includes(k) ? ' on' : ''}`}
                onClick={() => onSave(v, res ?? 'done', did.includes(k) ? did.filter(x => x !== k) : [...did, k], undefined, note)}>{k === OTHER ? '+ Other' : k}</button>)}
            </div>
            {did.includes(OTHER) && <input className={`note${!note.trim() ? ' needs' : ''}`} autoFocus placeholder="What else did you do? (not on the proposal)" value={note}
              onChange={e => setNote(e.target.value)} onBlur={() => { if (note !== (v.check?.note ?? '')) onSave(v, res ?? 'done', did, undefined, note); }} />}
          </>}
          <div className="small muted">{res === 'blocked' ? 'Why not?' : "Couldn't do it? Pick why:"}</div>
          <div className="chips">
            {BLOCK_REASONS.map(r => <button key={r.key} className={`chip${res === 'blocked' && v.check?.reason === r.key ? ' on' : ''}`}
              onClick={() => onSave(v, 'blocked', [], r.key, note)}>{r.label}</button>)}
          </div>
          {!did.includes(OTHER) && <input className="note" placeholder="Note for the office (optional)" value={note} onChange={e => setNote(e.target.value)}
            onBlur={() => { if (res && note !== (v.check?.note ?? '')) onSave(v, res, did, v.check?.reason, note); }} />}
        </div>
      )}
    </section>
  );
}
