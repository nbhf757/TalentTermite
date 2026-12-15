import { type CheckResult, type GameData, type Visit } from '../lib/crewGame';
import { expectedHours, type TimeData } from '../lib/crewTime';
import { clockLine, navLink } from '../lib/crewToday';

const fmtTime = (t?: string) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

// Crew lead job view (Nathan 2026-12-15: tap a job on the scoreboard to see it like layout A): when, who, where (tap to
// navigate), the job's items, the clock, and one big Done. FieldRoutes completion shows as done without a tap.
/** One big job card: when, who, where (tap to navigate), what we're doing, and one big Done. */
export default function CrewJobCard({ n, v, d, t, onSave, onMore }: {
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
