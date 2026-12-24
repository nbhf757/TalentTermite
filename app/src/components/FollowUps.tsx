import { useEffect, useRef, useState } from 'react';
import { loadFollowUps, sendFollowUp, skipFollowUp, stopFollowUps, type FollowUp } from '../lib/followups';
import { money as $ } from '../lib/proposalDoc';

/** Follow-up emails drafted this morning, waiting for the rep to read, edit, and send or skip (Nathan 2026-12-24). */
export default function FollowUps({ reload, onChange }: { reload: number; onChange: () => void }) {
  const [rows, setRows] = useState<FollowUp[]>([]);
  const [offer, setOffer] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [said, setSaid] = useState('');
  useEffect(() => { loadFollowUps().then(r => { setRows(r.rows); setOffer(r.offer); setErr(''); }).catch(e => setErr((e as Error).message)); }, [reload]);

  const loaded = useRef(false);
  useEffect(() => { if (rows.length) loaded.current = true; if (loaded.current) window.dispatchEvent(new CustomEvent('talent-followups', { detail: rows.length })); }, [rows]);

  if (!rows.length && !said && !err) return null;
  return (
    <>
      <h3>Follow-ups ready{rows.length > 0 && ` (${rows.length})`}</h3>
      {rows.length > 0 && <p className="small muted" style={{ marginTop: 0 }}>Drafted from each customer's own proposal. Nothing goes out until you tap Send.</p>}
      {said && <p className="small ok-text">{said}</p>}
      {err && navigator.onLine && <p className="warn small">Follow-ups did not load: {err}</p>}
      {rows.map(f => <Card key={f.id} f={f} offer={offer} onDone={t => { setSaid(t); setRows(rs => rs.filter(r => r.id !== f.id)); onChange(); }} />)}
    </>
  );
}

function Card({ f, offer, onDone }: { f: FollowUp; offer: string | null; onDone: (said: string) => void }) {
  const [subject, setSubject] = useState(f.subject);
  const [body, setBody] = useState(f.body);
  const [to, setTo] = useState(f.email);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async (fn: () => Promise<string>) => {
    setBusy(true); setErr('');
    try { onDone(await fn()); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <section className="card open-row followup">
      <div className="row-between"><strong>#{f.number} {f.customer}</strong><span>{$(f.total)}</span></div>
      <div className="small muted">{f.rep && <>{f.rep} · </>}{f.reason}{f.phone && <> · <a href={`tel:${f.phone.replace(/[^\d+]/g, '')}`}>{f.phone}</a></>}</div>
      {f.note && <div className="small warn-text">{f.note}</div>}
      <label className="small">To<input type="email" value={to} onChange={e => setTo(e.target.value)} /></label>
      <label className="small">Subject<input value={subject} maxLength={120} onChange={e => setSubject(e.target.value)} /></label>
      <label className="small">Message<textarea value={body} maxLength={3000} onChange={e => setBody(e.target.value)} /></label>
      <div className="small muted followup-adds">
        {offer && <div>{offer}</div>}
        <div>Added for you: an "Open your proposal" button, {f.rep ? `${f.rep}'s` : 'the rep\'s'} name and our phone number. Older signing links stop working.</div>
      </div>
      {err && <p className="warn small">{err}</p>}
      <div className="chips">
        <button className="primary" disabled={busy || !to.trim() || !subject.trim() || !body.trim()}
          onClick={() => go(async () => { const r = await sendFollowUp(f.id, { subject, body, to }); return r.unsure ? `#${f.number}: the mail server did not confirm. Check Sent in office@ before you write again.` : `Follow-up for #${f.number} sent to ${r.to}.`; })}>{busy ? 'Working…' : 'Send'}</button>
        <button disabled={busy} onClick={() => go(async () => { await skipFollowUp(f.id); return `Skipped #${f.number} this time.`; })}>Skip</button>
        <button disabled={busy} onClick={() => go(async () => { await stopFollowUps(f.proposal_id); return `No more follow-ups for #${f.number}.`; })}>Stop follow-ups</button>
      </div>
    </section>
  );
}
