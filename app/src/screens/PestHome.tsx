import { useCallback, useEffect, useState } from 'react';
import { findingLabel, fmtStart, loadToday, money, payRuleText, promptStops, statusLabel, towardNextText, type Board, type Stop, type Today } from '../lib/pest';
import PestBoard from './PestBoard';
import PestBonus from '../components/PestBonus';
import PestLeadSheet from './PestLeadSheet';
import ReviewAsk from '../components/ReviewAsk';
import type { ReviewLink } from '../lib/reviews';

const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
const short = (s: Stop) => (s.customer ?? '').replace(/^\d{5} /, '');

/**
 * A pest tech's one page (Nathan 2026-12-15). FieldRoutes is still where they run the route and record the service.
 * Here: a big "I saw something" button, today's homes with a crawl/attic look prompt, and where they stand.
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
  const [picker, setPicker] = useState(false);
  const [rev, setRev] = useState<string | null>(null); // which finished stop has the review ask open
  const reviewPts = 25;
  const load = useCallback(() => {
    if (preview) return;
    loadToday(pick).then(setData).catch(e => setErr((e as Error).message));
  }, [pick, preview]);
  useEffect(() => { load(); }, [load]);

  if (sheet) return <PestLeadSheet stop={sheet.stop} onClose={() => setSheet(null)}
    onSent={m => { setSheet(null); setPicker(false); setFlash(m); load(); window.scrollTo(0, 0); }} />;
  if (err && !data) return <div className="screen"><p className="warn-text">{err}</p></div>;
  if (!data) return <div className="screen"><p className="muted">Loading your route…</p></div>;

  const homes = promptStops(data.stops);
  // "See something, say something" (Nathan 2026-12-15): the big button opens today's jobs; tap the one you're at.
  if (picker) return (
    <div className="screen pest-home">
      <div className="row-between">
        <button onClick={() => setPicker(false)}>‹ Back</button>
        <strong>Which home?</strong>
        <span />
      </div>
      <p className="small muted">Tap the home where you saw it. Pop the crawl door or attic hatch and look: wet, fungus, rotten, sagging?</p>
      <section className="card">
        {data.stops.length === 0 && <p className="small muted">No jobs on your route today.</p>}
        {data.stops.map(s => (
          <button key={s.id} className="pest-stop" onClick={() => setSheet({ stop: s })}>
            <span className={`pest-dot${s.status === 1 ? ' done' : ''}`}>{s.status === 1 ? '✓' : fmtStart(s.start)}</span>
            <span className="pest-stop-main"><strong>{short(s)}</strong><span className="small muted">{s.address} · {s.type}</span></span>
            <span className="pest-stop-go">{s.leads ? 'Sent ✓' : 'This one ›'}</span>
          </button>
        ))}
      </section>
      <button className="link" onClick={() => setSheet({})}>Not on my route today</button>
    </div>
  );
  const left = data.stops.filter(s => s.status !== 1).length;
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

      <button className="primary pest-big" onClick={() => { setPicker(true); window.scrollTo(0, 0); }}>👀 See something, say something</button>

      {/* Nathan 2026-12-15: the game is the first thing a tech sees */}
      <PestBoard part="top" today={data.day} preview={previewBoard} asTech={asTech ? data.tech : undefined} />

      {/* Weekly production bonus with the Goldilocks gauge (Nathan 2026-12-16). Mike on his own page sees every tech. */}
      {!preview && <PestBonus asTech={asTech || pick ? data.tech : undefined} />}

      <p className="small muted" style={{ marginTop: 8 }}>At each home, pop the crawl door or attic hatch and look. Wet, fungus, rotten, sagging? Tap that home below, snap it, send it.</p>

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

      <section className="card">
        <div className="row-between" style={{ marginTop: 8 }}><strong>Today's homes to peek at</strong><span className="small muted">{homes.length}</span></div>
        {homes.length === 0 && <p className="small muted">Nothing left to check today.</p>}
        {homes.map(s => (
          <button key={s.id} className="pest-stop" onClick={() => setSheet({ stop: s })}>
            <span className={`pest-dot${s.status === 1 ? ' done' : ''}`}>{s.status === 1 ? '✓' : fmtStart(s.start)}</span>
            <span className="pest-stop-main"><strong>{short(s)}</strong><span className="small muted">{s.address} · {s.type}</span></span>
            <span className="pest-stop-go">Saw something ›</span>
          </button>
        ))}
        {data.stops.some(s => s.leads) && <p className="small ok" style={{ marginBottom: 0 }}>Lead sent from {data.stops.filter(s => s.leads).length} stop{data.stops.filter(s => s.leads).length > 1 ? 's' : ''} today.</p>}
      </section>

      {data.stops.some(s => s.status === 1) && (
        <section className="card">
          <div className="row-between" style={{ marginTop: 8 }}><strong>⭐ Ask for a Google review</strong><span className="small muted">+{reviewPts} pts each</span></div>
          <p className="small muted" style={{ margin: '2px 0 6px' }}>Happy customer? Let them scan your code or text them the link. A 4-5 star review counts for you.</p>
          {data.stops.filter(s => s.status === 1).map(s => (
            <div key={s.id} className="pest-review-row">
              <button className="pest-stop" onClick={() => setRev(rev === s.id ? null : s.id)}>
                <span className="pest-dot done">✓</span>
                <span className="pest-stop-main"><strong>{short(s)}</strong><span className="small muted">{s.address}</span></span>
                <span className="pest-stop-go">{rev === s.id ? 'Close' : 'Ask ›'}</span>
              </button>
              {rev === s.id && <ReviewAsk appointmentId={s.id} preview={reviewPreview} />}
            </div>
          ))}
        </section>
      )}

      <PestBoard part="more" today={data.day} preview={previewBoard} asTech={asTech ? data.tech : undefined} />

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
}
