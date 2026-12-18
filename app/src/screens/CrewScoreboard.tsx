import { CrewBadge, CrewBanner, crestFor } from '../components/CrewCrest';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { askForWork, OFFJOB, badges, callbackCost, callbackList, checkOff, crewDays, leaderboard, loadGame, monthBoard, nextMultText, onTime, onTimeRule, smsLink, streakMult, streaks, teamWins, weekChallenge, weekStart, type Board, type Challenge, type CheckResult, type GameData, type Rules, type Visit } from '../lib/crewGame';
import { busiestTruck, fmtMin, jobByHour, loadTime, mapLink, offJobFromTime, pace, paceCard, type TimeData } from '../lib/crewTime';
import { cleanWeek, clockToday, todayJobs, weekRace } from '../lib/crewToday';
import CrewJobCard from './CrewJobCard';
import { loadPhotos, photoState, type PhotoData } from '../lib/crewPhotos';
import { CallbacksCard, VisitCard } from './CrewGameScreen';
import { withReviews, type ReviewLink } from '../lib/reviews';
import CrewMaterials from '../components/CrewMaterials';
import { loadLogged, type LoggedMap, type VisitMaterials } from '../lib/crewMaterials';
import CrewBonus from '../components/CrewBonus';
import { loadBonus, sharedByVisit, type BonusData } from '../lib/crewBonus';
import { crewItemLabel, crewLeadLine, loadCrewLeads, type CrewLeads } from '../lib/crewLeads';
import { payRuleText, statusLabel } from '../lib/pest';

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
export default function CrewScoreboard({ onFull, crew, preview, previewTime, previewPhotos, reviewPreview, previewMaterials, previewBonus }: { onFull: () => void; crew?: string; previewBonus?: BonusData; reviewPreview?: ReviewLink; preview?: GameData; previewTime?: TimeData; previewPhotos?: PhotoData; previewMaterials?: { logged: LoggedMap; sheet?: VisitMaterials } }) {
  const [data, setData] = useState<GameData | null>(preview ? (previewTime ? { ...preview, offjob: offJobFromTime(previewTime) } : preview) : null);
  const [time, setTime] = useState<TimeData | null>(previewTime ?? null);
  const [photos, setPhotos] = useState<PhotoData | null>(previewPhotos ?? null); // CompanyCam check; the page works without it
  const [mats, setMats] = useState<LoggedMap>(previewMaterials?.logged ?? {}); // visits with materials logged (item count)
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  // Bonus (real money) lives behind its own button, never on the home screen (Nathan 2026-12-16). The button only shows
  // when the server says this person may see this crew's bonus (the lead, or an owner).
  const [bonus, setBonus] = useState<BonusData | null>(previewBonus ?? null);
  const [bonusOpen, setBonusOpen] = useState(false);
  useEffect(() => { if (!previewBonus) loadBonus(crew).then(setBonus).catch(() => setBonus(null)); }, [crew, previewBonus]);
  // The lead's own upsell leads and referral pay (Dec 18 2026); only the signed-in crew lead gets any.
  const [leads, setLeads] = useState<CrewLeads | null>(null);
  useEffect(() => { if (!preview && !crew) loadCrewLeads().then(setLeads).catch(() => setLeads(null)); }, [crew, preview]);
  const load = useCallback(() => {
    if (preview) return;
    loadGame(crew).then(d => { setData(d); withReviews(d).then(x => setData(cur => (cur && cur.today === x.today && cur.crew === x.crew ? { ...cur, reviews: x.reviews, review_points: x.review_points } : cur))); loadTime(d.crew).then(t => { setTime(t); setData(cur => (cur ? { ...cur, offjob: offJobFromTime(t) } : cur)); }).catch(() => setTime(null)); loadPhotos(crew).then(setPhotos).catch(() => setPhotos(null));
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
    const board = leaderboard(data), mboard = monthBoard(data);
    const race = weekRace(board, data.crew), mine = board.find(b => b.crew === data.crew);
    const month = data.today.slice(0, 7), wk = weekStart(data.today);
    const lost = days.filter(x => x.day >= wk && x.day <= data.today).reduce((a, x) => a + x.penalty, 0);
    return { today, all, jobs, days, streak: streaks(days).current, race, board, mboard,
      me: race && mine ? { place: race.place, medal: race.medal, row: { ...mine, lost } } : null,
      week: cleanWeek(days, wk, data.today), ontime: ot[ot.length - 1],
      challenge: weekChallenge(data, data.crew, wk, days), wins: teamWins(data), badges: badges(data, data.crew),
      cb: callbackCost(days, month), cbList: callbackList(days, month, data.today, data.rules) };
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

  if (bonusOpen && bonus) return (
    <div className="screen sb">
      <button className="link sb-back" onClick={() => setBonusOpen(false)}>← Scoreboard</button>
      <CrewBonus crew={crew} preview={previewBonus} initial={previewBonus ? undefined : bonus} onOpenJob={id => { setBonusOpen(false); go(id); }} />
    </div>
  );

  // One job, layout A: its card, then what's next.
  // a job opened from the bonus page can be an earlier day's visit
  const job = open ? view.all.find(v => v.id === open) ?? data.visits.find(v => v.id === open && v.crew === data.crew && !v.owed_from) : undefined;
  const shared = sharedByVisit(bonus);
  if (job) {
    const i = view.all.indexOf(job), rest = view.all.slice(i + 1).filter(v => !isDone(v));
    return (
      <div className="screen sb">
        <button className="link sb-back" onClick={() => go(null)}>← Scoreboard</button>
        {err && <p className="warn-text small">{err}</p>}
        {i >= 0 && <div className="small muted sb-of">Job {i + 1} of {view.all.length}</div>}
        {more ? <><VisitCard v={job} d={data} t={time} open onOpen={() => setMore(false)} onSave={save} />
          <button className="link small" onClick={() => setMore(false)}>← Back to the job</button></>
          : <CrewJobCard n={i + 1} v={job} d={data} t={time} onSave={save} onMore={() => setMore(true)} photos={job.reservice ? undefined : photos?.jobs[job.id]} reviewPreview={reviewPreview} shared={shared.get(job.id)} />}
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
  const ptsByDay = new Map(view.days.filter(x => x.state !== 'upcoming').map(x => [x.day, x.net] as [string, number]));
  const pc = time ? paceCard(time, data.today, ptsByDay) : null;
  const paceToday = pc?.isToday ? pc.pace ?? 0 : 0;
  const mult = streakMult(view.streak), next = nextMultText(view.streak);
  const goalPct = goal * data.rules.met_pct / 100;
  const wkDays = [0, 1, 2, 3, 4].map(i => { const day = addDay(weekStart(data.today), i); return { day, x: view.days.find(x => x.day === day) }; });

  return (
    <div className="screen sb game">
      {err && <p className="warn-text small">{err}</p>}
      {crestFor(data.crew) ? <CrewBanner crew={data.crew} sub={fmtDay(data.today)} /> : <div className="small muted sb-date">{fmtDay(data.today)}</div>}

      {/* Hero, like the pest tech game (Nathan 2026-12-15): two rings, green = points toward today's goal, blue = time on
          a job site toward the on-site goal. */}
      <section className="card">
        <div className="game-hero">
          <div className="game-ring">
            <svg width="132" height="132" viewBox="0 0 132 132" aria-hidden>
              <circle cx="66" cy="66" r="56" fill="none" stroke="#e5e7eb" strokeWidth="12" />
              <circle cx="66" cy="66" r="56" fill="none" stroke={met ? '#16a34a' : '#6aa121'} strokeWidth="12" strokeLinecap="round"
                strokeDasharray={C1} strokeDashoffset={C1 * (1 - clamp(goal ? net / goal : 0))} />
              <circle cx="66" cy="66" r="40" fill="none" stroke="#e5e7eb" strokeWidth="12" />
              <circle cx="66" cy="66" r="40" fill="none" stroke="#2563eb" strokeWidth="12" strokeLinecap="round"
                strokeDasharray={C2} strokeDashoffset={C2 * (1 - clamp(pc ? paceToday / pc.goalPace : 0))} />
            </svg>
            <div className="c"><div className="big">{net}</div><div className="lbl">pts today</div></div>
          </div>
          <div className="game-legend">
            <div><span className="dot" style={{ background: '#6aa121' }} /><span>Points today<br />
              <b>{net} of {goal}</b>{today && today.booked > 0 ? <span className="small muted"> · {today.booked} possible</span> : ''}</span></div>
            <div><span className="dot" style={{ background: '#2563eb' }} /><span>Pace today<br />
              <b>{pc?.isToday && pc.pace != null ? `${pc.pace} pts/hr` : '–'}</b> <span className="small muted">goal {pc?.goalPace ?? 15}</span></span></div>
            {view.me && <span className="game-rank">{view.me.medal ? `${view.me.medal} ` : ''}{view.me.place} of {view.board.length} this week</span>}
          </div>
        </div>
        <div className="sb-big">{!today || today.booked === 0 ? 'No crew work today' : met ? (net > goal ? `Goal hit! +${net - goal} bonus` : 'Goal hit!') : `${Math.max(0, Math.ceil(goalPct) - net)} pts to go`}</div>
        {today && today.booked > goal && !met && <div className="sb-possible">🎯 <b>{today.booked} pts possible today</b> · +{today.booked - goal} bonus</div>}
        {jobs.length > 0 && <div className="small muted sb-center">{done.length} of {jobs.length} job{jobs.length === 1 ? '' : 's'} done in FieldRoutes</div>}

        <div className="game-streak">
          <span className="f">{view.streak > 0 ? '🔥' : '🧊'}</span>
          <div>
            <b>{view.streak > 0 ? `${view.streak}-day streak` : 'Start a streak today'}</b>
            <div className="small muted">Days at goal{mult > 1 ? <> · <b className="game-mult">{mult}× bonus points</b></> : ''}</div>
            {next && <div className="small muted">{next}</div>}
          </div>
          <div className="game-week" aria-label="This week">
            {wkDays.map(({ day, x }, i) => (
              <i key={day} title={x ? `${x.net} pts` : ''}
                className={!x ? '' : x.state === 'met' ? 'ok' : x.state === 'missed' ? 'miss' : x.state === 'today' ? 'live' : ''}>{'MTWTF'[i]}</i>
            ))}
          </div>
        </div>
      </section>

      {today && today.light && !met && today.booked > 0 && (
        <div className="light-banner">{today.asked ? <span>✅ You asked for more work. Finish it all and today counts toward your streak.</span> : <>
          <span>Only {today.booked} of {goal} pts booked today.</span>
          <button className="primary" onClick={() => ask(data.today)}>🙋 Ask for more work</button></>}
        </div>
      )}

      {view.all.length > 0 && <section className="card sb-jobs">
        {[...done, ...left, ...view.all.filter(v => v.reservice)].map(v => (
          <button key={v.id} className={`sb-row${isDone(v) ? '' : ' muted'}`} onClick={() => go(v.id)}>
            <span>{isDone(v) ? `✓ ${short(v)}` : `${fmtTime(v.start)} ${short(v)}`}{v.reservice ? <span className={v.charged ? 'cb-text' : 'muted'}> · {v.charged ? 'callback' : 'return visit'}</span> : ''}</span>
            <span className={isDone(v) ? 'ok-text' : ''}>{camBadge(v)}{!v.reservice && v.id in mats ? <span className="sb-cam ok" title="Materials logged">🧱✓</span> : null}{isDone(v) ? 'Done' : v.points > 0 ? `${v.points} pts` : ''} ›</span>
          </button>))}
      </section>}
      {photoLine && <div className={`small sb-center ${photoLine.all ? 'ok-text' : 'warn-text'}`}>{photoLine.text}</div>}
      {view.all.length > 0 && <div className="small muted sb-center">Tap a job for the address, the work, the clock, photos and materials used.</div>}

      {time && pc && <PaceCard t={time} p={pc} today={data.today} pts={ptsByDay} />}

      {leads && <CrewLeadsCard d={leads} month={data.today.slice(0, 7)} />}

      {bonus && <button className="sb-bonus-btn" onClick={() => { setBonusOpen(true); window.scrollTo(0, 0); }}>💵 My bonus <span className="muted">›</span></button>}

      <div className="sb-stats two">
        <div className="sb-stat"><b>⏰ {view.ontime ? signed(view.ontime.score) : '–'}</b><span className="small">{view.ontime && view.ontime.day === data.today ? 'on time today' : 'on time last day'}</span></div>
        <div className="sb-stat"><b className={clock != null && clock < 0 ? 'warn-text' : ''}>🏁 {clock == null ? '–' : hm(clock)}</b><span className="small">{clock == null || clock >= 0 ? 'beat the clock' : 'over the clock'}</span></div>
      </div>

      <ChallengeCard c={view.challenge} rule={onTimeRule(data.rules, fmtTime).replace(/^\w/, ch => ch.toLowerCase())} />

      <section className="card">
        <div className="row-between"><h3 className="game-h">Leaderboard</h3>
          <div className="chips">{(['week', 'month'] as const).map(k => <button key={k} className={period === k ? 'primary' : ''} onClick={() => setPeriod(k)}>{k === 'week' ? 'Week' : 'Month'}</button>)}</div></div>
        <p className="game-sub">Every crew sees this. Points {period === 'week' ? 'this week' : 'this month'}, scaled to each crew's own goal.</p>
        <table className="game-lb"><tbody>
          {(period === 'week' ? view.board : view.mboard).map((r, i, all) => (
            <tr key={r.crew} className={r.crew === data.crew ? 'me' : ''}>
              <td className="pos">{r.points > 0 && i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</td>
              <td className="race"><CrewBadge crew={r.crew} />{r.crew}{r.crew === data.crew ? ' (you)' : ''}{r.streak >= 3 ? ` 🔥${r.streak}` : ''}
                <span className="meta small muted"> · {r.callbacks} callback{r.callbacks === 1 ? '' : 's'} this month{r.challengePts ? ' · 🎯' : ''}</span>
                <div className="game-bar"><span style={{ width: `${Math.max(0, (r.points / Math.max(1, ...all.map(x => x.points))) * 100)}%` }} /></div></td>
              <td className="pt">{r.points.toLocaleString('en-US')}</td>
            </tr>))}
        </tbody></table>
        {period === 'week' && view.race && <p className="small" style={{ marginBottom: 0 }}>{view.race.text}</p>}
      </section>

      <h3 className="game-h">🔁 Return visits this month</h3>
      <p className="game-sub">Callbacks on your crew's work. Each one costs {data.rules.callback_penalty} pts.</p>
      <CallbacksCard cb={view.cb} list={view.cbList} rules={data.rules} />

      {view.me && <PointsCard b={view.me.row} rules={data.rules} />}

      {view.wins.length > 0 && <section className="card game-feed">
        <h3 className="game-h">Team wins</h3>
        <p className="game-sub">Shout-outs from the last week</p>
        {view.wins.map((w, i) => <div key={i} className={w.review ? 'review' : ''}>{w.icon} <b>{w.crew}</b> {w.text} <span className="small muted">· {new Date(`${w.day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })}</span></div>)}
      </section>}

      <section className="card">
        <h3 className="game-h">Badges</h3>
        <p className="game-sub">{view.badges.filter(b => b.earned).length} of {view.badges.length} earned</p>
        <div className="game-badges">{view.badges.map(b => (
          <div key={b.key} className={`game-badge${b.earned ? ' got' : ''}`}><span className="i">{b.icon}</span>{b.name}<br /><span className="game-badge-how">{b.how}</span></div>))}</div>
      </section>

      <button className="ct-full" onClick={onFull}>📊 Full scoreboard</button>
    </div>
  );
}

/** The lead's upsell leads: count, pay toward the next $50, and the last few with where they stand. */
function CrewLeadsCard({ d, month }: { d: CrewLeads; month: string }) {
  return (
    <section className="card">
      <h3 className="game-h">💡 Your leads</h3>
      <div className="small">{crewLeadLine(d, month)}</div>
      <div className="small muted">{payRuleText(d.pay)}. Tap "Customer wants more work?" on a job to send one.</div>
      {d.recent.length > 0 && <ul className="small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
        {d.recent.slice(0, 4).map(r => <li key={r.id}>{r.customer ?? 'Customer'}: {r.findings.map(crewItemLabel).join(', ')} · <b>{statusLabel(r.status)}</b>
          {r.counts === false && r.not_counted ? <span className="muted"> (doesn't count: {r.not_counted})</span> : null}</li>)}
      </ul>}
    </section>
  );
}

const C1 = 2 * Math.PI * 56, C2 = 2 * Math.PI * 40;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const addDay = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** This week's challenge (pest game style): goal days, on-time days, no callbacks -> bonus. */
function ChallengeCard({ c, rule }: { c: Challenge; rule: string }) {
  const parts = [Math.min(1, c.goalDays / c.needGoal), Math.min(1, c.onTimeDays / c.needOnTime), c.callbacks === 0 ? 1 : 0];
  return (
    <section className="card game-quest">
      <h3 className="game-h">This week's challenge 🎯</h3>
      <div>Hit goal <b>{c.needGoal} days</b>, be <b>{rule}</b> on <b>{c.needOnTime} days</b>, <b>no callbacks</b> → <b>+{c.bonus} bonus</b></div>
      <div className="game-bar"><span style={{ width: `${Math.round((parts.reduce((a, b) => a + b, 0) / 3) * 100)}%` }} /></div>
      <div className="small muted">{c.won ? '✓ Done! Bonus is yours if you hold it through Friday. ' : ''}
        {c.goalDays} of {c.needGoal} goal days · {c.onTimeDays} of {c.needOnTime} on time · {c.callbacks ? `${c.callbacks} callback${c.callbacks === 1 ? '' : 's'}` : 'no callbacks'} · ends Friday</div>
    </section>
  );
}

/** How points work (pest game style): this week's points by where they came from. */
function PointsCard({ b, rules }: { b: Board & { lost: number }; rules: Rules }) {
  const line = (label: React.ReactNode, pts: number) => (
    <><span>{label}</span><span className={`p${pts < 0 ? ' neg' : ''}`}>{pts >= 0 ? '+' : '−'}{Math.abs(Math.round(pts))}</span></>);
  return (
    <section className="card">
      <h3 className="game-h">How points work</h3>
      <p className="game-sub">Your points this week</p>
      <div className="game-pts">
        {line(<>✅ Finished work <span className="small muted">(100 pts = a full day's goal, never multiplied)</span></>, b.base + b.lost)}
        {b.lost > 0 && line(<>🔁 Callbacks <span className="small muted">({rules.callback_penalty} each)</span></>, -b.lost)}
        {line(<>⏰ {onTimeRule(rules, fmtTime)} <span className="small muted">({rules.leave_by ? `+${(rules.ontime_points ?? 10) / 2} each met, −${(rules.ontime_points ?? 10) / 2} each missed` : `+${rules.ontime_points ?? 10} on time, −${rules.ontime_points ?? 10} late`})</span></>, b.onTime)}
        {(b.offJobPts ?? 0) < 0 && line(<>🛑 Off-job stops <span className="small muted">(−{OFFJOB.points} per {OFFJOB.every} min parked away from a job, past lunch)</span></>, b.offJobPts ?? 0)}
        {(b.teamFixes ?? 0) > 0 && line(<>🤝 Team player × {b.teamFixes} <span className="small muted">(+5 for each return visit on another crew's work)</span></>, b.teamPts ?? 0)}
        {(b.reviews ?? 0) > 0 && line(<>⭐ Google reviews × {b.reviews} <span className="small muted">(+{b.reviewPts! / b.reviews!} each, 4-5 stars)</span></>, b.reviewPts ?? 0)}
        {line(<>🔥 Streak multiplier on on-time & review points <span className="small muted">(5+ days 1.2×, 10+ 1.35×, 20+ 1.5×)</span></>, b.streakPts)}
        {line(<>🎯 Weekly challenge</>, b.challengePts)}
        <span><b>Total</b></span><span className="p">{b.points}</span>
      </div>
      <p className="small muted" style={{ marginBottom: 0 }}>Points are for bragging rights. FieldRoutes and truck GPS fill them in, nothing to tap.</p>
    </section>
  );
}

/** Pace (Nathan 2026-12-15, picked "Pace + wasted-time penalty" over the hours-on-site goal): points finished per hour
 *  on a job site, so finishing early scores better than filling the day. Off-job stops (parked away from a job, the shop,
 *  approved stops and lunch) cost points and are listed so the lead sees where the time went. */
function PaceCard({ t, p, today, pts }: { t: TimeData; p: NonNullable<ReturnType<typeof paceCard>>; today: string; pts: Map<string, number> }) {
  const [open, setOpen] = useState(false);
  const max = Math.max(p.goalPace * 1.5, p.pace ?? 0, p.avgPace ?? 0), at = (x: number) => `${Math.min(100, (x / max) * 100)}%`;
  const pen = Math.floor(p.offMin / OFFJOB.every) * OFFJOB.points;
  const fmtT = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}`; };
  return (
    <section className="card sb-site" role="button" onClick={() => setOpen(!open)}>
      {/* Nathan 2026-12-16: "explain it simply, in the graphic itself" */}
      <div className="row-between"><span className="sb-label time">🏁 Pace {p.isToday ? 'today' : 'last workday'}</span>
        <span className="small muted">{open ? 'Less ▴' : 'Details ▾'}</span></div>
      <div className="sb-site-num"><b>{p.pace == null ? '–' : p.pace}</b> <span className="small muted">points per hour on a job</span></div>
      <div className="sb-pace-math small">
        <span><b>{p.pts} pts</b> earned</span><span className="op">÷</span><span><b>{fmtMin(p.job)}</b> on job sites</span><span className="op">=</span><span><b>{p.pace ?? '–'}</b> pts/hr</span>
      </div>
      <div className="sb-site-bar" role="img" aria-label={`Pace ${p.pace ?? 0} points an hour, goal ${p.goalPace}`}>
        <i style={{ width: at(p.pace ?? 0) }} className={(p.pace ?? 0) >= p.goalPace ? 'met' : ''} />
        <span className="sb-goal" style={{ left: at(p.goalPace) }}><em>goal {p.goalPace}</em></span>
        {p.avgPace != null && <span className="sb-avg" style={{ left: at(p.avgPace) }}><em>your usual {p.avgPace}</em></span>}
      </div>
      <div className="sb-pace-ends small muted"><span>◀ slower</span><span>faster ▶</span></div>
      <div className={`small sb-pace-say ${(p.pace ?? 0) >= p.goalPace ? 'ok-text' : ''}`}>{p.pace == null ? 'Starts when your first job is done.'
        : p.pace >= p.goalPace ? `✅ Ahead of goal pace. A goal day is 100 pts in ${p.goalHours} h.`
        : `A goal day is 100 pts in ${p.goalHours} h (${p.goalPace}/hr). Finish jobs to raise it; sitting on site to kill time lowers it.`}</div>
      <div className={`small sb-offjob ${pen ? 'warn-text' : 'ok-text'}`}>{p.offMin < 1 ? '✅ No off-job stops' : `🛑 Off-job stops ${fmtMin(p.offMin)}${pen ? ` (−${pen} pts)` : ' (under 15 min, no points lost)'}`}</div>
      <div className="small muted">Off-job stop = parked somewhere that isn't a job, the shop or an approved supply stop, past your 30 min lunch. −{OFFJOB.points} pts per {OFFJOB.every} min.</div>
      {open && <>
        {p.stops.length > 0 && <div className="sb-detail" onClick={e => e.stopPropagation()}>
          <div className="small"><b>Off-job stops</b></div>
          {p.stops.map((s, k) => (
            <div key={k} className="row-between small sb-stop"><span>{fmtT(s.start)}–{fmtT(s.end)} · {s.label ?? 'Unlisted spot'}{s.break ? <span className="muted"> (incl. {s.break}m lunch)</span> : ''}</span>
              <span>{fmtMin(s.minutes - (s.break ?? 0))}{s.lat != null && s.lon != null && <> · <a href={mapLink(s.lat, s.lon)} target="_blank" rel="noreferrer">map</a></>}</span></div>))}
          <div className="small muted">Supply house or fuel stop? Ask the office to mark it approved and it stops counting.</div>
        </div>}
        <SiteDetail t={t} day={p.day} today={today} goal={p.goalPace} pts={pts} />
      </>}
    </section>
  );
}

/** Tapped open (Nathan 2026-12-15): on a job hour by hour, and this week's pace day by day. */
function SiteDetail({ t, day, today, goal, pts }: { t: TimeData; day: string; today: string; goal: number; pts: Map<string, number> }) {
  const hours = jobByHour(busiestTruck(t, day));
  const nowH = day === today ? new Date().getHours() : 24;
  const hr = (h: number) => `${((h + 11) % 12) + 1}`;
  const week = [0, 1, 2, 3, 4].map(i => { const d = addDay(weekStart(today), i), tr = busiestTruck(t, d);
    return { day: d, pace: tr ? pace(pts.get(d) ?? 0, tr.job) : null }; });
  return (
    <div className="sb-detail" onClick={e => e.stopPropagation()}>
      <div className="small"><b>On a job, hour by hour</b></div>
      <div className="sb-hours">{hours.map(h => (
        <div key={h.hour} className={`sb-hour${h.hour > nowH ? ' later' : ''}`} title={`${hr(h.hour)}:00: ${Math.round(h.minutes)} min on a job`}>
          <b style={{ height: `${Math.min(100, (h.minutes / 60) * 100)}%` }} /></div>))}</div>
      <div className="sb-hour-labels">{hours.map(h => <span key={h.hour}>{hr(h.hour)}</span>)}</div>
      <div className="small" style={{ marginTop: 14 }}><b>Pace this week</b> <span className="muted">(green line = goal {goal} pts/hr)</span></div>
      <div className="sb-week">{week.map(w => (
        <div key={w.day} className={`sb-wday${w.day === day ? ' on' : ''}`}>
          <div className="sb-wbar"><i className="sb-wgoal" />{w.pace != null && <b style={{ height: `${Math.min(100, (w.pace / (goal * 1.25)) * 100)}%` }} className={w.pace >= goal ? 'met' : ''} />}</div>
          <span>{new Date(`${w.day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })}</span>
          <b className="small">{w.pace == null ? '–' : w.pace}</b>
        </div>))}</div>
    </div>
  );
}
