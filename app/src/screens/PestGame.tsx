import { useEffect, useState } from 'react';
import { loadShoutouts, shoutText, type Shoutouts } from '../lib/reviews';
import { BADGES, boardRange, feedText, firstPlaceTip, gapText, loadGame, medal, money, multFor, ordinal, streakTip, type Game, type GameRow } from '../lib/pest';

const RANGES = [{ key: 'week', label: 'This week' }, { key: 'month', label: 'This month' }, { key: 'last_month', label: 'Last month' }] as const;
type RangeKey = typeof RANGES[number]['key'];
const DOW = ['M', 'T', 'W', 'T', 'F'];

/**
 * The pest tech game (Nathan 2026-12-15). Two linked behaviors: time on site that matches the FieldRoutes allotment,
 * and leads sent from the homes they're at (sales credit follows). Points, a streak multiplier, a weekly challenge,
 * a leaderboard everyone sees, team wins and badges. Points are bragging rights only; pay is the referral card.
 * leaderboardOnly: the office/lead view under the full table.
 */
export default function PestGame({ today, asTech, leaderboardOnly = false, preview, previewReviews, view = 'all' }: {
  today: string; asTech?: string; leaderboardOnly?: boolean; preview?: Game; previewReviews?: Shoutouts;
  /** Tech home (Nathan 2026-12-17 "clean, not too much data"): 'home' = score, challenge, leaderboard;
   *  'details' = points breakdown, team wins, badges (one tap away). */
  view?: 'all' | 'home' | 'details';
}) {
  const [rv, setRv] = useState<Shoutouts | null>(previewReviews ?? null);
  const [range, setRange] = useState<RangeKey>('week');
  const [g, setG] = useState<Game | null>(preview ?? null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (preview) return;
    const r = boardRange(range, today);
    setG(null); setErr('');
    loadGame(r.from, r.to, asTech).then(setG).catch(e => setErr((e as Error).message));
    // Google reviews credited to techs (Nathan 2026-12-15): the points are already in the server's totals; this is for
    // the shout-outs and the points breakdown. Last 14 days for the feed, the period for the count.
    const f = new Date(`${today}T12:00:00Z`); f.setUTCDate(f.getUTCDate() - 14);
    const from = [r.from, f.toISOString().slice(0, 10)].sort()[0];
    loadShoutouts(from, r.to).then(setRv).catch(() => setRv(null));
  }, [range, today, asTech, preview]);

  const chips = (
    <div className="chips" style={{ marginTop: 6 }}>
      {RANGES.map(r => <button key={r.key} className={range === r.key ? 'primary' : ''} onClick={() => setRange(r.key)}>{r.label}</button>)}
    </div>
  );
  const period = range === 'week' ? 'this week' : range === 'month' ? 'this month' : 'last month';

  if (leaderboardOnly) {
    return (
      <section className="card">
        <h3 className="game-h">Game leaderboard</h3>
        {chips}
        {err && <p className="warn-text small">{err}</p>}
        {!g ? <p className="muted small">Loading…</p> : <Leaderboard g={g} period={period} />}
      </section>
    );
  }
  if (err) return <section className="card"><p className="warn-text small">{err}</p></section>;
  if (!g) return <section className="card"><p className="muted small">Loading your scoreboard…</p></section>;
  const me = g.rows.find(r => r.me);
  const fortnight = (() => { const f = new Date(`${g.today}T12:00:00Z`); f.setUTCDate(f.getUTCDate() - 14); return f.toISOString().slice(0, 10); })();
  const pestReviews = (rv?.rows ?? []).filter(x => x.kind === 'pest' && x.day >= fortnight).slice(0, 5);

  return (
    <div className="game">
      {view !== 'details' && <section className="card">
        <h3 className="game-h">Your {range === 'week' ? 'week' : range === 'month' ? 'month' : 'last month'}</h3>
        <p className="game-sub">Do the stop right, look while you're there. Points come from both.</p>
        {chips}
        {me ? <Hero g={g} me={me} /> : <p className="muted small">No scored stops yet in this period.</p>}
      </section>}

      {view === 'details' && chips}
      {view !== 'home' && g.mine && <PointsCard g={g} period={period} reviews={(rv?.rows ?? []).filter(x => x.kind === 'pest' && x.who === g.me && x.day >= g.from && x.day <= g.to).length} reviewPts={rv?.points ?? 25} />}
      {view !== 'details' && g.challenge && <Challenge g={g} />}

      {view !== 'details' && <section className="card">
        <h3 className="game-h">Leaderboard</h3>
        <p className="game-sub">Everyone sees this. Points {period}.</p>
        <Leaderboard g={g} period={period} />
      </section>}

      {view !== 'home' && (g.feed.length > 0 || pestReviews.length > 0) && (
        <section className="card game-feed">
          <h3 className="game-h">Team wins</h3>
          <p className="game-sub">Shout-outs from the last two weeks</p>
          {pestReviews.map((x, i) => <div key={`r${i}`} className="review">⭐ <b>{x.who.split(' ')[0]}</b> got a {shoutText(x)}</div>)}
          {g.feed.map((e, i) => { const t = feedText(e); return <div key={i}>{t.icon} <b>{t.who}</b>{t.rest}</div>; })}
        </section>
      )}

      {view !== 'home' && g.badges && (
        <section className="card">
          <h3 className="game-h">Badges</h3>
          <p className="game-sub">{BADGES.filter(b => g.badges![b.key]).length} of {BADGES.length} earned</p>
          <div className="game-badges">
            {BADGES.map(b => (
              <div key={b.key} className={`game-badge${g.badges![b.key] ? ' got' : ''}`}>
                <span className="i">{b.icon}</span>{b.label}{b.sub && <><br /><span className="small muted">{b.sub}</span></>}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Ring({ outer, inner, points }: { outer: number; inner: number; points: number }) {
  const C1 = 2 * Math.PI * 56, C2 = 2 * Math.PI * 40;
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  return (
    <div className="game-ring">
      <svg width="132" height="132" viewBox="0 0 132 132" aria-hidden>
        <circle cx="66" cy="66" r="56" fill="none" stroke="#e5e7eb" strokeWidth="12" />
        <circle cx="66" cy="66" r="56" fill="none" stroke="#6aa121" strokeWidth="12" strokeLinecap="round"
          strokeDasharray={C1} strokeDashoffset={C1 * (1 - clamp(outer))} />
        <circle cx="66" cy="66" r="40" fill="none" stroke="#e5e7eb" strokeWidth="12" />
        <circle cx="66" cy="66" r="40" fill="none" stroke="#2563eb" strokeWidth="12" strokeLinecap="round"
          strokeDasharray={C2} strokeDashoffset={C2 * (1 - clamp(inner))} />
      </svg>
      <div className="c"><div className="big">{points.toLocaleString('en-US')}</div><div className="lbl">points</div></div>
    </div>
  );
}

function Hero({ g, me }: { g: Game; me: GameRow }) {
  const goal = g.rules.streak_pct;
  const leadGoal = g.challenge?.goal_leads ?? g.rules.weekly_leads;
  const weekLeads = g.challenge?.leads ?? me.leads;
  const mult = multFor(me.streak, g.rules);
  return (
    <>
      <div className="game-hero">
        <Ring outer={(me.on_pct ?? 0) / 100} inner={weekLeads / leadGoal} points={me.points} />
        <div className="game-legend">
          <div><span className="dot" style={{ background: '#6aa121' }} /><span>On-target stops<br />
            <b>{me.on_pct != null ? `${me.on_pct}%` : '–'}</b> <span className="small muted">goal {goal}%{(me.on_pct ?? 0) >= goal ? ' ✓' : ''}</span></span></div>
          <div><span className="dot" style={{ background: '#2563eb' }} /><span>Leads this week<br />
            <b>{weekLeads} of {leadGoal}</b> <span className="small muted">weekly goal</span></span></div>
          <span className="game-rank">{me.pos <= 3 ? `${medal(me.pos)} ` : ''}{ordinal(me.pos)} of {me.of}</span>
        </div>
      </div>
      <div className="game-streak">
        <span className="f">{me.streak > 0 ? '🔥' : '🧊'}</span>
        <div>
          <b>{me.streak > 0 ? `${me.streak}-day streak` : 'Start your streak'}</b>{mult > 1 ? <> · <b className="game-mult">{mult}× points</b></> : ''}
          <div className="small game-streak-tip">{streakTip(me.streak, g.week_days?.find(d => d.day === g.today)?.pct, g.rules).body}</div>
        </div>
        {g.week_days && (
          <div className="game-week" aria-label="This week">
            {g.week_days.map((d, i) => (
              <i key={d.day} title={d.pct != null ? `${d.pct}%` : ''}
                className={d.pct == null ? '' : d.pct >= goal ? 'ok' : d.day < g.today ? 'miss' : 'live'}>{DOW[i]}</i>
            ))}
          </div>
        )}
      </div>
      <HowToWin g={g} me={me} />
    </>
  );
}

/** "To pull into first..." / "Start your streak by..." (Nathan 2026-12-15: make the goals obvious). */
function HowToWin({ g, me }: { g: Game; me: GameRow }) {
  const tips = [firstPlaceTip(g.rows, g.rules)].filter(t => t && me);
  if (!tips.length) return null;
  return (
    <div className="game-tips">
      {tips.map(t => (
        <div key={t!.title} className="game-tip">
          <span className="i">{t!.icon}</span>
          <div><b>{t!.title}</b><div className="small">{t!.body}</div></div>
        </div>
      ))}
    </div>
  );
}

function PointsCard({ g, period, reviews, reviewPts }: { g: Game; period: string; reviews: number; reviewPts: number }) {
  const m = g.mine!, r = g.rules;
  const me = g.rows.find(x => x.me);
  const bonus = (me?.challenge_wins ?? 0) * r.challenge_bonus;
  const line = (label: React.ReactNode, pts: number) => (
    <><span>{label}</span><span className={`p${pts < 0 ? ' neg' : ''}`}>{pts >= 0 ? '+' : '−'}{Math.abs(Math.round(pts))}</span></>
  );
  return (
    <section className="card">
      <h3 className="game-h">How points work</h3>
      <p className="game-sub">Your points {period}</p>
      <div className="game-pts">
        {line(<>✅ Stops on target × {m.on_target} <span className="small muted">({r.on_target} each)</span></>, m.on_target_pts)}
        {line(<>👀 Counted leads × {m.leads} <span className="small muted">({r.lead} each)</span></>, m.leads_pts)}
        {line(<>📅 Leads that booked an inspection × {m.booked} <span className="small muted">({r.booked} each)</span></>, m.booked_pts)}
        {reviews > 0 && line(<>⭐ Google reviews × {reviews} <span className="small muted">({reviewPts} each, 4-5 stars)</span></>, reviews * reviewPts)}
        {line(<>🔥 Streak multiplier <span className="small muted">(5+ days 1.2×, 10+ 1.35×, 20+ 1.5×)</span></>, m.streak_pts)}
        {bonus > 0 && line(<>🎯 Weekly challenge won × {me?.challenge_wins}</>, bonus)}
        {line(<>⏱️ Rushed stops × {m.rushed} <span className="small muted">(under half the time)</span></>, m.rushed_pts)}
      </div>
      <p className="small muted" style={{ marginBottom: 0 }}>Points are for bragging rights. Sold leads add sales credit and pay, shown in your referral pay.</p>
    </section>
  );
}

function Challenge({ g }: { g: Game }) {
  const c = g.challenge!;
  const leadsPart = Math.min(1, c.leads / c.goal_leads);
  const timePart = c.on_pct == null ? 0 : Math.min(1, c.on_pct / c.goal_pct);
  const won = c.leads >= c.goal_leads && (c.on_pct ?? 0) >= c.goal_pct;
  return (
    <section className="card game-quest">
      <h3 className="game-h">This week's challenge 🎯</h3>
      <div>Send <b>{c.goal_leads} leads</b> and keep <b>{c.goal_pct}% on target</b> → <b>+{c.bonus} bonus</b></div>
      <div className="game-bar"><span style={{ width: `${Math.round(((leadsPart + timePart) / 2) * 100)}%` }} /></div>
      <div className="small muted">
        {won ? '✓ Done! Bonus is yours if you hold it through Friday. ' : ''}
        {c.leads} of {c.goal_leads} leads · {c.on_pct != null ? `${c.on_pct}%` : '–'} on target · ends Friday
      </div>
    </section>
  );
}

function Leaderboard({ g, period }: { g: Game; period: string }) {
  const top = Math.max(1, ...g.rows.map(r => r.points));
  const gap = gapText(g.rows, g.rules);
  return (
    <>
      <table className="game-lb">
        <tbody>
          {g.rows.map(r => (
            <tr key={r.tech} className={r.me ? 'me' : ''}>
              <td className="pos">{medal(r.pos)}</td>
              <td className="race">
                {r.tech}{r.me ? ' (you)' : ''}{r.streak >= 5 ? ` 🔥${r.streak}` : ''}
                <span className="meta"> · {r.on_pct != null ? `${r.on_pct}%` : '–'} on target · {r.leads} lead{r.leads === 1 ? '' : 's'}{r.booked ? ` (${r.booked} booked)` : ''} · {money(r.credit)} credit</span>
                <div className="game-bar"><span style={{ width: `${Math.max(0, (r.points / top) * 100)}%` }} /></div>
              </td>
              <td className="pt">{r.points.toLocaleString('en-US')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {gap && <p className="small" style={{ marginBottom: 0 }}>{gap}</p>}
      {!g.rows.some(r => r.me) && <p className="small muted" style={{ marginBottom: 0 }}>
        Points {period}: +{g.rules.on_target} per on-target stop, +{g.rules.lead} per counted lead, +{g.rules.booked} when it books,
        {' '}{g.rules.rushed} per rushed stop, × streak multiplier, +{g.rules.challenge_bonus} weekly challenge. Bragging rights only.
      </p>}
    </>
  );
}
