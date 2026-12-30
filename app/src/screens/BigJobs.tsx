import { useEffect, useState } from 'react';
import { aiNote, loadBigJobs, phoneText, waitWhy, type BigJobs as Data } from '../lib/callList';
import './CallList.css';

/** Corry's older big jobs (Nathan 2026-12-30). The reps have the same customers on their own lists, so each row says who reached them last. Shows nothing for anyone else. */
export default function BigJobs() {
  const [d, setD] = useState<Data | null>(null);
  useEffect(() => { let live = true; loadBigJobs().then(x => live && setD(x), () => {}); return () => { live = false; }; }, []);
  if (!d?.customers.length) return null;
  const rows = d.customers.map(c => ({ c, wait: waitWhy(c, d.today, d.rest_days) })).sort((a, b) => Number(!!a.wait) - Number(!!b.wait));
  const day = (s: string) => new Date(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });
  return (
    <section className="card">
      <h3>Big proposals to call</h3>
      <p className="small muted">The reps call these customers too. Call from Podium so everyone can see it.</p>
      {rows.map(({ c, wait }) => (
        <div key={c.key} className="agent-row">
          <div className="agent-row-main">
            <strong>{c.customer || c.address}</strong>
            <div className="small muted">{[c.city, `${c.rep ?? 'No rep'}’s proposal, sent ${day(c.sent_at)}`].filter(Boolean).join(', ')}</div>
            {c.work && <div className="small">{c.work}</div>}
            {wait ? <div className="small warn-text">{wait}.</div> : <div className="small">{c.last_at ? `Last contact: ${c.last_who} ${c.last_kind === 'call' ? 'called' : 'texted'} ${day(c.last_at)}.` : 'No calls or texts from us found.'}</div>}
            {aiNote(c, d.text_after) && <div className="small">{aiNote(c, d.text_after)}</div>}
            {c.note && <div className="small warn-text">FieldRoutes note: {c.note}</div>}
          </div>
          <div className="agent-row-side small">
            <div><b>${Math.round(c.amount ?? 0).toLocaleString('en-US')}</b></div>
            {c.phone && <button onClick={() => void navigator.clipboard?.writeText(phoneText(c.phone!)).catch(() => {})}>Copy {phoneText(c.phone)}</button>}
            {c.url && <a href={c.url} target="_blank" rel="noreferrer">Proposal</a>}
          </div>
        </div>
      ))}
    </section>
  );
}
