import { useCallback, useEffect, useState } from 'react';
import { findingLabel, fmtStart, loadToday, refreshToday, money, payRuleText, statusLabel, towardNextText, type Board, type Stop, type Today } from '../lib/pest';
import PestBoard from './PestBoard';
import PestBonus from '../components/PestBonus';
import PestLeadSheet from './PestLeadSheet';
import ReviewAsk from '../components/ReviewAsk';
import type { ReviewLink } from '../lib/reviews';

const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
const short = (s: Stop) => (s.customer ?? '').replace(/^\d{5} /, '');

/**
 * A pest tech's one page (Nathan 2026-12-15). FieldRoutes is still where they run the route and record the service.
 * Home (Nathan 2026-12-17, "clean, cohesive"): two big actions (see something / ask for a review), the score and
 * leaderboard. The customer list, bonus + pay, and points detail are each one tap away.
 * The pest lead (Mike Lemley) and the office can switch to any tech's route; their scoreboard shows everyone.
 */
export default function PestHome({ canPick = false, startTech, preview, previewBoard, asTech = false, reviewPreview }: {
  reviewPreview?: ReviewLink;
  canPick?: boolean; startTech?: string; preview?: Today; previewBoard?: Board;
  /** "View as tech": the scoreboard shows only what the picked tech sees (own numbers + rank) */
  asTech?: boolean;
}) {
  const [data, setData] = useState<Today | null>(preview ?? null);
  const [pick, setPick] = useState<string | undefined>(startTech);
  const [err, setErr] = useState('');
  const [sheet, setSheet] = useState<{ stop?: Stop } | null>(null);
  const [flash, setFlash] = useState('');
  const [view, setView] = useState<null | 'see' | 'review' | 'bonus' | 'stats'>(null);
  const [rev, setRev] = useState<string | null>(null); // which finished stop has the review ask open
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    if (preview || refreshing) return;
    setRefreshing(true);
    refreshToday(pick).then(setData).catch(e => setErr((e as Error).message)).finally(() => setRefreshing(false));
  };
  const reviewPts = 25;
  const load = useCallback(() => {
    if (preview) return;
    loadToday(pick).then(setData).catch(e => setErr((e as Error).message));
  }, [pick, preview]);
  useEffect(() => { load(); }, [load]);

  if (sheet) return <PestLeadSheet stop={sheet.stop} onClose={() => setSheet(null)}
    onSent={m => { setSheet(null); setView(null); setFlash(m); load(); window.scrollTo(0, 0); }} />;
  if (err && !data) return <div className="screen"><p className="warn-text">{err}</p></div>;
  if (!data) return <div className="screen"><p className="muted">Loading your route…</p></div>;

  // Nathan 2026-12-17: home stays clean (score + two big actions + leaderboard); everything else is one tap away.
  const done = data.stops.filter(s => s.status === 1);
  const left = data.stops.length - done.length;
  const leadsToday = data.stops.filter(s => s.leads).length;
  const back = (title: string) => (
    <div className="row-between pest-sub-head">
      <button onClick={() => { setView(null); window.scrollTo(0, 0); }}>‹ Back</button>
      <strong>{title}</strong>
      <span style={{ width: 60 }} />
    </div>
  );
  const open = (v: typeof view) => { setView(v); window.scrollTo(0, 0); };

  // "See something, say something": every customer on today's route; tap the one you're at.
  if (view === 'see') return (
    <div className="screen pest-home">
      {back('See something, say something')}
      <p className="small muted">Pop the crawl door or attic hatch and look. Wet, fungus, rotten, sagging? Tap that home, snap a photo, send it.</p>
      <section className="card">
        <div className="row-between" style={{ marginTop: 8 }}><strong>Your customers today</strong><span className="small muted">{data.stops.length}{left ? `, ${left} to go` : ''}</span></div>
        {data.stops.length === 0 && <p className="small muted">No jobs on your route today.</p>}
        {data.stops.map(s => (
          <button key={s.id} className="pest-stop" onClick={() => setSheet({ stop: s })}>
            <span className={`pest-dot${s.status === 1 ? ' done' : ''}`}>{s.status === 1 ? '✓' : s.anytime ? 'Any' : fmtStart(s.start)}</span>
            <span className="pest-stop-main"><strong>{short(s)}</strong><span className="small muted">{s.address} · {s.type}</span></span>
            <span className="pest-stop-go">{s.leads ? 'Sent ✓' : 'Saw something ›'}</span>
          </button>
        ))}
        {leadsToday > 0 && <p className="small ok" style={{ marginBottom: 0 }}>Lead sent from {leadsToday} stop{leadsToday > 1 ? 's' : ''} today.</p>}
      </section>
      <button className="link" onClick={() => setSheet({})}>Not on my route today</button>
    </div>
  );

  if (view === 'review') return (
    <div className="screen pest-home">
      {back('Ask for a Google review')}
      <p className="small muted">Happy customer? Let them scan your code or text them the link. Every 4-5 star review that names you is +{reviewPts} pts.</p>
      <section className="card">
        <div className="row-between" style={{ marginTop: 8 }}><strong>Finished today</strong><span className="small muted">{done.length}</span></div>
        {done.length === 0 && <p className="small muted">Finish a stop in FieldRoutes and it shows up here within about 10 minutes.</p>}
        {done.map(s => (
          <div key={s.id} className="pest-review-row">
            <button className="pest-stop" onClick={() => setRev(rev === s.id ? null : s.id)}>
              <span className="pest-dot done">✓</span>
              <span className="pest-stop-main"><strong>{short(s)}</strong><span className="small muted">{s.address}</span></span>
              <span className="pest-stop-go">{rev === s.id ? 'Close' : 'Ask ›'}</span>
            </button>
            {rev === s.id && <ReviewAsk appointmentId={s.id} preview={reviewPreview} />}
          </div>
        ))}
        <button className="link" disabled={refreshing} onClick={refresh}>{refreshing ? 'Checking FieldRoutes…' : 'Just finished one? Check FieldRoutes now'}</button>
      </section>
    </div>
  );

  if (view === 'bonus') return (
    <div className="screen pest-home">
      {back('My bonus & pay')}
      {/* Weekly production bonus with the Goldilocks gauge (Nathan 2026-12-16). Mike on his own page sees every tech. */}
      {!preview && <PestBonus asTech={asTech || pick ? data.tech : undefined} />}
      {data.earned && (
        <section className="card pest-earned">
          <div className="row-between" style={{ marginTop: 8 }}><strong>Your referral pay</strong><span className="small muted">{payRuleText(data.pay)}</span></div>
          <div className="pest-earned-row">
            <div><div className="pest-earned-big">{money(data.earned.month.total)}</div><div className="small muted">this month</div></div>
            <div><div className="pest-earned-big">{money(data.earned.year.total)}</div><div className="small muted">this year</div></div>
            <div><div className="pest-earned-big">{money(data.earned.year.sales_credit)}</div><div className="small muted">sales credit this year</div></div>
          </div>
          <div className="pest-progress" aria-label={towardNextText(data.earned.month, data.pay)}>
            {Array.from({ length: data.earned.month.set_size }, (_, i) => <span key={i} className={i < data.earned!.month.toward_next ? 'on' : ''} />)}
          </div>
          <div className="small muted">{towardNextText(data.earned.month, data.pay)} · {data.earned.sold} sold all time</div>
        </section>
      )}
      {data.recent.length > 0 && (
        <section className="card">
          <div style={{ marginTop: 8 }}><strong>Your recent leads</strong></div>
          {data.recent.map(l => (
            <div key={l.id} className="line small">
              <span className="line-name">{l.customer ?? 'Customer'}<span className="muted"> · {l.findings.map(findingLabel).join(', ')}</span>
                {l.counts === false && <span className="warn-text"> · Doesn't count: {l.not_counted}</span>}</span>
              <span className={`pest-status ${l.status}`}>{statusLabel(l.status)}{l.status === 'sold' && l.sales_credit ? ` · ${money(l.sales_credit)} credit, ${money(l.earned)} pay` : ''}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  );

  if (view === 'stats') return (
    <div className="screen pest-home">
      {back('Points, badges & stats')}
      <PestBoard part="top" gameView="details" today={data.day} preview={previewBoard} asTech={asTech ? data.tech : undefined} />
      <PestBoard part="more" today={data.day} preview={previewBoard} asTech={asTech ? data.tech : undefined} />
    </div>
  );

  return (
    <div className="screen pest-home">
      {flash && <p className="ok pest-flash" onClick={() => setFlash('')}>✓ {flash}</p>}
      <div className="row-between">
        <div>
          <h2 style={{ margin: '4px 0 0' }}>{data.tech}</h2>
          <div className="small muted">{fmtDay(data.day)} · {data.stops.length} stops{left ? `, ${left} to go` : ''}</div>
        </div>
        {canPick && data.techs.length > 1 && (
          <select value={pick ?? data.tech} onChange={e => setPick(e.target.value)} aria-label="Whose route" className="pest-pick">
            {data.techs.map(t => <option key={t}>{t}</option>)}
          </select>
        )}
      </div>

      {/* The two things a tech does here, big and side by side */}
      <div className="pest-actions">
        <button className="pest-action see" onClick={() => open('see')}>
          <span className="i">👀</span><b>See something, say something</b>
          <span className="sub">{leadsToday ? `${leadsToday} sent today ✓` : `${data.stops.length} customers today`}</span>
        </button>
        <button className="pest-action ask" onClick={() => open('review')}>
          <span className="i">⭐</span><b>Ask for a review</b>
          <span className="sub">+{reviewPts} pts · {done.length} finished</span>
        </button>
      </div>

      {/* Score, this week's challenge and the leaderboard. Nothing else on the home page. */}
      <PestBoard part="top" gameView="home" today={data.day} preview={previewBoard} asTech={asTech ? data.tech : undefined} />

      <button className="sb-bonus-btn" onClick={() => open('bonus')}><span>💵 My bonus &amp; pay</span><span>›</span></button>
      <button className="sb-bonus-btn" onClick={() => open('stats')}><span>🏆 Points, badges &amp; stats</span><span>›</span></button>
    </div>
  );
}
