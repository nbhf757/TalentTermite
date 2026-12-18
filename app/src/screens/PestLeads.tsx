import { useEffect, useState } from 'react';
import { crewItemLabel } from '../lib/crewLeads';
import { STATUS, findingLabel, leadClosed, leadFunnel, leadOpen, loadLeads, photoUrls, setLeadCounts, setLeadStatus, statusLabel, type Lead, type LeadStatus } from '../lib/pest';

const $ = (v: number) => v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Tech leads for the office (Nathan 2026-12-15): what pest techs saw, with photos. Booked and sold (with $) fill in on
 *  their own from FieldRoutes and app proposals (Nathan: the office shouldn't have to come back and enter the sale);
 *  the buttons are only for No sale or to correct it. Sold leads count on the tech's scoreboard. */
export default function PestLeads({ preview }: { preview?: Lead[] }) {
  const [leads, setLeads] = useState<Lead[] | null>(preview ?? null);
  const [err, setErr] = useState('');
  const [show, setShow] = useState<'open' | 'all'>('open');
  useEffect(() => { if (!preview) loadLeads().then(setLeads).catch(e => setErr((e as Error).message)); }, [preview]);
  if (err) return <div className="screen"><p className="warn-text">{err}</p></div>;
  if (!leads) return <div className="screen"><p className="muted">Loading tech leads…</p></div>;
  const f = leadFunnel(leads);
  const list = show === 'open' ? leads.filter(leadOpen) : leads;
  const update = (l: Lead) => setLeads(leads.map(x => (x.id === l.id ? l : x)));
  return (
    <div className="screen">
      <div className="pest-tiles">
        <div className="pest-tile"><div className="small muted">Leads</div><div className="pest-val">{f.total}</div></div>
        <div className="pest-tile"><div className="small muted">New (call them)</div><div className="pest-val">{f.new}</div></div>
        <div className="pest-tile"><div className="small muted">Booked</div><div className="pest-val">{f.booked}</div></div>
        <div className="pest-tile"><div className="small muted">Sold</div><div className="pest-val">{f.sold}</div>{f.sold_amount > 0 && <div className="small muted">{$(f.sold_amount)}</div>}</div>
      </div>
      <div className="chips" style={{ margin: '8px 0' }}>
        <button className={show === 'open' ? 'primary' : ''} onClick={() => setShow('open')}>Open ({f.new + f.booked})</button>
        <button className={show === 'all' ? 'primary' : ''} onClick={() => setShow('all')}>All</button>
      </div>
      <p className="small muted">Booked and sold fill in on their own from FieldRoutes and app proposals (checked every 30 minutes). Use the buttons only for No sale or to fix one.</p>
      {list.length === 0 && <p className="muted">No {show === 'open' ? 'open ' : ''}tech leads yet. They show up here the moment a tech sends one.</p>}
      {list.map(l => <LeadCard key={l.id} l={l} onChange={update} preview={!!preview} />)}
    </div>
  );
}

function LeadCard({ l, onChange, preview }: { l: Lead; onChange: (l: Lead) => void; preview: boolean }) {
  const [urls, setUrls] = useState<string[]>([]);
  const [amount, setAmount] = useState(l.sold_amount != null ? String(l.sold_amount) : '');
  const [note, setNote] = useState(l.office_note ?? '');
  const [err, setErr] = useState('');
  useEffect(() => { if (!preview) photoUrls(l.photos).then(setUrls).catch(() => setUrls([])); }, [l.photos, preview]);
  const save = async (status: LeadStatus) => {
    const sold = status === 'sold' ? Number(amount.replace(/[$,]/g, '')) || null : null;
    const next = { ...l, status, sold_amount: sold, office_note: note || null, status_at: new Date().toISOString() };
    onChange(next);
    if (preview) return;
    try { await setLeadStatus(l.id, status, sold, note || null); } catch (e) { setErr((e as Error).message); onChange(l); }
  };
  const flipCounts = async (counts: boolean) => {
    if (!counts && !note.trim()) { setErr('Type the reason in the office note first.'); return; }
    setErr('');
    const next = { ...l, counts, not_counted: counts ? null : `Marked by office: ${note.trim()}` };
    onChange(next);
    if (preview) return;
    try { await setLeadCounts(l.id, counts, note.trim()); } catch (e) { setErr((e as Error).message); onChange(l); }
  };
  return (
    <section className={`card pest-lead ${l.status}`}>
      <div className="row-between" style={{ marginTop: 8 }}>
        <div><strong>{l.customer_name ?? 'Customer'}</strong><div className="small muted">{l.address}</div></div>
        <span className={`pest-status ${leadClosed(l) ? 'no_sale' : l.status}`}>{leadClosed(l) ? 'Closed' : statusLabel(l.status)}</span>
      </div>
      <div className="small" style={{ margin: '6px 0' }}>
        <strong>{l.tech_name ?? 'Tech'}</strong>{l.source === 'crew' ? ` (${l.crew ?? 'crew'} crew lead)` : ''} · {when(l.created_at)}{l.fr_customer_id ? ` · FR #${l.fr_customer_id}` : ''}
        {l.alert && !l.alert.ok && <span className="warn-text"> · email didn't go out</span>}
      </div>
      <ul className="small" style={{ margin: '4px 0', paddingLeft: 18 }}>{l.findings.map(k => <li key={k}>{k.startsWith('u_') ? crewItemLabel(k) : findingLabel(k)}</li>)}</ul>
      {l.note && <p className="small" style={{ margin: '4px 0' }}>“{l.note}”</p>}
      {l.homeowner && <p className="small" style={{ margin: '4px 0' }}>Homeowner: {l.homeowner === 'told' ? 'tech told them' : 'not home'}</p>}
      <p className="small" style={{ margin: '4px 0' }}>
        {l.counts === false
          ? <><span className="warn-text">Doesn't count toward the $50{leadClosed(l) ? ', closed' : ''}: {l.not_counted}</span> <button className="link small" onClick={() => flipCounts(true)}>Count it (reopen)</button></>
          : <><span className="muted">Counts toward the tech's $50.</span> <button className="link small" onClick={() => flipCounts(false)}>Doesn't count, close it (reason in office note)</button></>}
      </p>
      {(l.auto_booked || l.auto_sold) && (
        <p className="small ok" style={{ margin: '4px 0' }}>
          {l.auto_booked && <>Booked: {l.auto_booked}<br /></>}
          {l.auto_sold && <>Sold: {l.auto_sold}</>}
          <span className="muted" style={{ fontWeight: 400 }}> (from FieldRoutes)</span>
        </p>
      )}
      {urls.length > 0 && <div className="pest-thumbs">{urls.map(u => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" /></a>)}</div>}
      <div className="form-grid" style={{ marginTop: 6 }}>
        <label className="small">Office note<input value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. booked with Ricky 12/18" /></label>
        <label className="small">Sold amount<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="$ when sold" /></label>
      </div>
      <div className="chips" style={{ marginTop: 6 }}>
        {STATUS.filter(s => s.key !== 'new').map(s => (
          <button key={s.key} className={l.status === s.key ? 'primary' : ''} onClick={() => save(s.key)}>{s.label}</button>
        ))}
        {l.status !== 'new' && <button className="link small" onClick={() => save('new')}>Back to new</button>}
      </div>
      {err && <p className="warn-text small">{err}</p>}
    </section>
  );
}
