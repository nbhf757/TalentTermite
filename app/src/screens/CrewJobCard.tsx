import { type CheckResult, type GameData, type Visit } from '../lib/crewGame';
import ReviewAsk from '../components/ReviewAsk';
import type { ReviewLink } from '../lib/reviews';
import { expectedHours, type TimeData } from '../lib/crewTime';
import { clockLine, navLink } from '../lib/crewToday';
import { fmtClock, photoState, type JobPhotos } from '../lib/crewPhotos';
import { useState } from 'react';
import CrewLeadSheet from './CrewLeadSheet';

const fmtTime = (t?: string) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

// Crew lead job view (Nathan 2026-12-15: tap a job on the scoreboard to see it like layout A): when, who, where (tap to
// navigate), the job's items, the clock, and one big Done. FieldRoutes completion shows as done without a tap.
/** One big job card: when, who, where (tap to navigate), what we're doing, and one big Done. */
export default function CrewJobCard({ n, v, d, t, onSave, onMore, photos, reviewPreview, shared }: {
  /** Other crews on this job (bonus split by items, Nathan 2026-12-16). */ shared?: string[];
  reviewPreview?: ReviewLink; n: number; v: Visit; d: GameData; t: TimeData | null; onSave: (v: Visit, r: CheckResult | null, did?: string[]) => void; onMore: () => void;
  photos?: JobPhotos;
}) {
  const [ask, setAsk] = useState(false); // "take your after photos first?" before an app Done
  const [mine, setMine] = useState<string[] | null>(null); // shared job: items this crew did (unsaved edits)
  const [lead, setLead] = useState(false); // "Customer wants more work" sheet (crew upsell leads, Dec 18 2026)
  const [leadMsg, setLeadMsg] = useState('');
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
  const ps = photoState(photos, done);
  const cam = photos && !('none' in photos) ? photos : null;
  if (lead) return <CrewLeadSheet appointmentId={v.id} customer={v.customer} address={v.address} onClose={() => setLead(false)}
    onSent={m => { setLead(false); setLeadMsg(m); }} />;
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
      {ps && (
        <div className={`ct-photos${ps.after ? ' ok' : ask ? ' ask' : ''}`}>
          <div className="ct-photo-steps">
            <span className={ps.before ? 'on' : ''}>{ps.before ? '✓' : '○'} Before{cam?.first ? ` ${fmtClock(cam.first)}` : ''}</span>
            <span className={ps.after ? 'on' : ''}>{ps.after ? '✓' : '○'} After{ps.after && cam?.last ? ` ${fmtClock(cam.last)}` : ''}</span>
            {cam && cam.photos > 0 && <span className="small muted">{cam.photos} photo{cam.photos === 1 ? '' : 's'}</span>}
          </div>
          <div className="small">{ask ? 'Take your after photos first? They show the customer, and the office, the finished work.' : ps.text}</div>
          {!ps.after && <a className="ct-cam" href={cam?.camera ?? 'ccam://'}>📷 Open CompanyCam camera</a>}
          {ask && <button className="link small" onClick={() => { setAsk(false); onSave(v, 'done', shared ? v.check?.did ?? [] : v.last_day ? v.lines ?? [] : []); }}>Mark done without photos</button>}
        </div>
      )}
      {shared && shared.length > 0 && lines.length > 0 && (() => {
        const picked = mine ?? v.check?.did ?? [];
        const dirty = mine != null && mine.join('|') !== (v.check?.did ?? []).join('|');
        return (
          <div className="ct-shared">
            <div><b>🤝 Shared with {shared.join(', ')}.</b> Tap the items your crew finished. Your bonus counts the items you tap.</div>
            <div className="chips">{lines.map(l => (
              <button key={l} className={`chip${picked.includes(l) ? ' on' : ''}`}
                onClick={() => setMine(picked.includes(l) ? picked.filter(x => x !== l) : [...picked, l])}>{picked.includes(l) ? '✓ ' : ''}{l}</button>))}</div>
            {dirty && <button className="primary small" onClick={() => { onSave(v, res === 'partial' ? 'partial' : 'done', mine!); setMine(null); }}>Save my items</button>}
          </div>);
      })()}
      <div className="ct-actions">
        <button className={`ct-done${done ? ' on' : ''}`} disabled={fr && !v.check}
          onClick={() => { if (!done && ps && !ps.after && !ask) { setAsk(true); return; } setAsk(false); onSave(v, done ? null : 'done', done ? [] : shared ? v.check?.did ?? [] : (v.last_day ? v.lines ?? [] : [])); }}>
          {fr && !v.check ? '✓ Done in FieldRoutes' : done ? '✓ Done' : 'Done'}
        </button>
        {<button className="link small" onClick={onMore}>{res === 'partial' ? '½ Part done (change)' : res === 'blocked' ? "Couldn't (change)" : 'Not all done?'}</button>}
      </div>
      {v.day <= d.today && (leadMsg
        ? <div className="small ct-lead-sent">💡 {leadMsg}</div>
        : <button className="link small ct-lead" onClick={() => setLead(true)}>💡 Customer wants more work? Send a lead</button>)}
      {!v.reservice && v.day === d.today && <ReviewAsk appointmentId={v.id} preview={reviewPreview} />}
    </section>
  );
}
